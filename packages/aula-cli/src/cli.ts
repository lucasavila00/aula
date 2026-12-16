#!/usr/bin/env node
// `aula`: storyboard-first narrated aula videos. Every command reads the entry module that the
// `aula.json` of the root (the current folder, or `--root`) names: a video or a series (`tokens`
// reads it only with `--video`). This entry point builds the capabilities once and runs one command.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, watch } from "node:fs";
import module from "node:module";
import net from "node:net";
import { Worker } from "node:worker_threads";
import * as fs from "node:fs/promises";
import os from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

import type { ResolvedVideo } from "@beff/aula";
import type { PoolCapability } from "aula-project";
import type { DateCapability, FetchCapability } from "aula-project/node";

import type {
  ClockCapability,
  CueGroupCapability,
  CueTimesCapability,
  EnvCapability,
  FreeMemoryCapability,
  HostedFilesCapability,
  LogCapability,
  MusicCapability,
  MusicFilesCapability,
  NarratorCapability,
  RenderCapability,
  SpawnCapability,
  ThreadCapability,
  TimerCapability,
  WatchCapability,
  WeightsCapability,
} from "./capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import type { Args, CommandName } from "./args.ts";
import { PACKAGE } from "./package.ts";

// Node's compile cache (its code cache, and the code of the TypeScript files without their
// types), kept between runs in NODE_COMPILE_CACHE, or in node-compile-cache in the temp folder.
// Node compiles the modules of the static imports before any line of this file runs, so the
// other modules are imported below, after the call. A worker thread starts with a copy of
// process.env: the variable turns the cache on in the workers of the pool too.
process.env.NODE_COMPILE_CACHE ??= join(os.tmpdir(), "node-compile-cache");
module.enableCompileCache(process.env.NODE_COMPILE_CACHE);

const { Capabilities } = await import("@beff/diy");
const { assetCache, keptCueTimes, timeEachCue } = await import("aula-voice/node");
const { poolSize } = await import("aula-project");
const { LOW_PRIORITY, nodePool, POOL_WORKER, physicalCores, WORKER_MEMORY } = await import("./pool-node.ts");

// aula runs at a low priority (nice 10, #1221), so the desktop and the other programs stay
// responsive. On Linux nice is per thread: each worker thread sets it too (pool-worker.ts). A
// process that already runs at a lower priority keeps it.
if (os.getPriority(0) < LOW_PRIORITY) os.setPriority(0, LOW_PRIORITY);
const { createRender } = await import("./render.ts");
const { aulaVoiceWeights, hostedFileBytes, musicStemBytes, musicStemSamples, pooledNarrators } =
  await import("./aula-voice.ts");
const { refuseLanguageVideo, requiredLanguage, tokensFor } = await import("./tokens.ts");

// A closed output pipe (`aula preview … | head -1`) does not stop the work: the command
// finishes and writes its files. Its later output goes nowhere.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
});

// The interface is made only when `tokens` reads it: made before the root is loaded, the
// piped stdin would run out and close before a line is read.
function readLines(): ReturnType<typeof createInterface> {
  return createInterface({ input: process.stdin, crlfDelay: Infinity });
}

/** The size of the worker pool and the cores behind it: one worker for each core that this process
 * may use, and not more than the free memory holds (`poolSize`). The pool writes one line with both
 * numbers when its first worker starts (#1366). */
function workers(): { readonly size: number; readonly cores: number } {
  const available = os.availableParallelism();
  const cpuinfo = existsSync("/proc/cpuinfo") ? readFileSync("/proc/cpuinfo", "utf8") : "";
  const cores = Math.min(available, physicalCores(cpuinfo) ?? available);
  return { size: poolSize(cores, os.freemem(), WORKER_MEMORY), cores };
}

const sizedWorkers = workers();

const base = Capabilities.create<ClockCapability | EnvCapability | FsCapability | LogCapability | SpawnCapability>({
  clock: {
    now: () => performance.now(),
    timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)),
    pause: () => new Promise((done) => setImmediate(done)),
  },
  env: { variables: process.env, temp: os.tmpdir(), parallelism: sizedWorkers.size },
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: {
    out: (line) => process.stdout.write(`${line}\n`),
    write: (text) => process.stdout.write(text),
    err: (line) => process.stderr.write(`${line}\n`),
  },
  spawn,
});

const { diagnosticsOf } = await import("aula-engine");
const { printDiagnostics } = await import("./problems.ts");
const { host, loadEntry } = await import("./video.ts");
const { commandLine } = await import("./args.ts");
const { checkOptions, noticeOption, rootOf, run, siteOptions, voiceOption, webOptions } = await import("./run.ts");

// The worker pool of this process: up to one worker thread for each core, started by need, each
// one only when the free memory holds it now.
// The cues of the narration and the chapters of a render are its tasks. It closes when the command ends, also after an error (`await using`).
await using workerPool = nodePool(
  Capabilities.extend(
    base,
    Capabilities.create<FreeMemoryCapability | ThreadCapability | TimerCapability>({
      thread: (entry, options) => new Worker(entry, options),
      freeMemory: () => os.freemem(),
      timer: (seconds, then) => {
        const timeout = setTimeout(then, seconds * 1000);
        return { [Symbol.dispose]: () => clearTimeout(timeout) };
      },
    }),
  ),
  base.env.parallelism,
  POOL_WORKER,
  sizedWorkers.cores,
);
const pool = Capabilities.create<PoolCapability>({ pool: workerPool });
const render = createRender(pool);
// The narrators of each voice, one cue for each task of the pool. Their files are in the asset
// cache (`AULA_CACHE`, or ~/.cache/aula/assets), and each worker loads a voice on its first cue of
// that voice.
const cache = assetCache(process.env, os.homedir());
// The result of timing each cue, kept between runs of one aula install: in
// node_modules/.cache/aula/cues of the install (this file is under its node_modules folder). A
// source checkout of aula (this file is not under node_modules) keeps nothing: its code changes
// under the same install.
const here = fileURLToPath(import.meta.url);
const install = here.indexOf(`${sep}node_modules${sep}`);
const { cliVersion } = await import("./package.ts");
const version = await cliVersion(base, PACKAGE);
const cueTimes = Capabilities.create<CueTimesCapability>({
  cueTimes:
    install < 0
      ? timeEachCue
      : keptCueTimes(base, join(here.slice(0, install), "node_modules", ".cache", "aula", "cues"), version),
});
// The downloads of the asset cache connect to one address of the host, in the order of the
// system's resolver (which puts IPv4 first on a host with no global IPv6 address). Node's default
// tries each address of the host for 250 ms (happy eyeballs), on a timer of this event loop: while
// `check` keeps the loop busy for more than 250 ms at a time, each attempt "times out" though its
// connection is made, and the download fails with ETIMEDOUT (the cold web caches of CI, where IPv6
// is unreachable).
net.setDefaultAutoSelectFamily(false);
const narrator = pooledNarrators(Capabilities.extend(Capabilities.extend(base, pool), cueTimes), fetch, cache);
const capabilities = Capabilities.extend(
  base,
  Capabilities.extend(
    pool,
    Capabilities.create<CueGroupCapability | MusicCapability | NarratorCapability | RenderCapability>({
      narrator,
      cueGroup: () => narrator.group(),
      render,
      music: musicStemSamples(base, fetch, cache),
    }),
  ),
);

/** The commands that narrate (or time the narration): their first tasks are cues. */
const NARRATES = new Set(["check", "site", "preview", "export", "timeline"]);

/** The commands that print the out-of-date notice (#1651). */
const NOTICES = new Set(["check", "timeline", "preview", "export", "site", "web"]);

/** The working directory: the CLI names files from it. */
const cwd = process.cwd();

/** The out-of-date line of this run, printed on stderr as the last line. */
let notice: string | undefined | null;

async function main(argv: readonly string[]): Promise<number> {
  const line = commandLine(argv);
  if (line.kind === "print") {
    // With no command, the list of the commands is an error: a call with nothing to do.
    if (line.error) capabilities.log.err(line.text);
    else capabilities.log.out(line.text);
    return line.error ? 1 : 0;
  }
  if (line.kind === "version") {
    capabilities.log.out(version);
    return 0;
  }
  const { command, args } = line;
  const { oneVersion, refreshLatest, updateNotice } = await import("aula-project/node");
  // The three aula packages have one version, or the command does not run.
  await oneVersion(capabilities, rootOf(cwd, args), version);
  // The out-of-date notice comes from the cache file of the install, and the request of the
  // latest version runs for the time of the command. A source checkout of aula has no install.
  if (install < 0 || !NOTICES.has(command)) return runCommand(command, args);
  const updateFile = join(here.slice(0, install), "node_modules", ".cache", "aula", "update.json");
  using latest = refreshLatest(
    Capabilities.extend(
      capabilities,
      Capabilities.create<DateCapability | FetchCapability>({ date: () => Date.now(), fetch }),
    ),
    updateFile,
  );
  const outdated = await updateNotice(capabilities, updateFile, version);
  // `web` runs until it is stopped: it prints the line before it serves.
  if (command === "web" && outdated != null) capabilities.log.err(outdated);
  else notice = outdated;
  return await runCommand(command, args);
}

/** Runs the command `command` with its arguments `args`: the exit code. */
async function runCommand(command: CommandName, args: Args): Promise<number> {
  // A command that narrates starts one worker at once: its load overlaps the start of the command.
  if (NARRATES.has(command)) narrator.warm();
  if (command === "web") {
    const options = webOptions(cwd, args);
    const { serve } = await import("./web/server.ts");
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
    // The server watches the folders of the files that the page reads, and serves aula-voice's
    // English weight file from the model cache (the pt-BR one comes from its host).
    const web = Capabilities.create<HostedFilesCapability | MusicFilesCapability | WatchCapability | WeightsCapability>(
      {
        weights: aulaVoiceWeights(base, fetch, cache, "en"),
        musicFiles: musicStemBytes(base, fetch, cache),
        hostedFiles: hostedFileBytes(base, fetch, cache),
        watch: (folder, changed) => {
          // A folder that is not there is not watched.
          if (!existsSync(folder)) return { close: () => undefined };
          const watcher = watch(folder, (_event, file) => changed(file == null ? folder : join(folder, file)));
          // The folder went away: any of its modules may have changed.
          watcher.on("error", () => changed(folder));
          return watcher;
        },
      },
    );
    await serve(Capabilities.extend(capabilities, web), { ...options, stop: stop.signal });
    return 0;
  }
  if (command === "site") {
    const { site } = await import("./site.ts");
    const hosted = Capabilities.create<HostedFilesCapability>({ hostedFiles: hostedFileBytes(base, fetch, cache) });
    const options = siteOptions(cwd, args);
    // The checks of `aula check` on the videos of the site first: an error means no site (ADR 10).
    const { checkRoot } = await import("./commands.ts");
    if (!(await checkRoot(capabilities, cwd, options.folder, [], false, options.includeDrafts ?? false))) return 1;
    return (await site(Capabilities.extend(capabilities, hosted), options)) ? 0 : 1;
  }
  if (command === "check") {
    const { checkRoot } = await import("./commands.ts");
    const options = checkOptions(cwd, args);
    return (await checkRoot(
      capabilities,
      cwd,
      options.root,
      options.only,
      options.json,
      options.includeDrafts,
      options.video,
    ))
      ? 0
      : 1;
  }
  if (command === "tokens") {
    const { tokens } = await import("./commands.ts");
    // With --video, the texts are read with the lexicon of that video, in its language: a test of a
    // reading. With no --video, --language gives the language, with no lexicon.
    const given = args.values.get("--language");
    refuseLanguageVideo(args.values.get("--video"), given);
    if (!args.values.has("--video"))
      return (await tokens(capabilities, tokensFor(requiredLanguage(given), {}), readLines())) ? 0 : 1;
    const video = await pickVideo(args, command, rootOf(cwd, args));
    const read = tokensFor(video.language, video.theme.narration.lexicon);
    return (await tokens(capabilities, read, readLines())) ? 0 : 1;
  }
  // The commands of one video: the video of the root, or `--video <id>` of its series.
  const root = rootOf(cwd, args);
  const picked = await pickVideo(args, command, root);
  return (await run(capabilities, cwd, root, command, picked, args.positional, args.flags, args.values)) ? 0 : 1;
}

/** The one video of a command: the video of the root `root`, or `--video <id>` of its series,
 * resolved for the run's `--voice` and `--notice` (#1461). */
async function pickVideo(args: Args, command: string, root: string): Promise<ResolvedVideo> {
  const { isAulaSeries, recommendedVoice, resolveVideos } = await import("@beff/aula");
  const { oneVideo } = await import("aula-project");
  const { inputsOf } = await import("aula-project/node");
  const loaded = await loadEntry(capabilities, cwd, root);
  const given = voiceOption(args.values);
  const voice = given == null ? recommendedVoice : () => given;
  const { videos } = resolveVideos(loaded.entry, inputsOf(loaded, voice, noticeOption(args.values)));
  const video = args.values.get("--video");
  return oneVideo(videos, {
    command,
    entry: relative(cwd, loaded.file),
    series: isAulaSeries(loaded.entry),
    video: video == null ? undefined : String(video),
    includeDrafts: args.flags.has("--include-drafts"),
  });
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  // An error of a user module is at its line, from the working directory.
  await printDiagnostics(capabilities, cwd, diagnosticsOf(e, host(capabilities, cwd)), (text) =>
    capabilities.log.err(text.trimEnd()),
  );
  process.exitCode = 1;
}
if (notice != null) capabilities.log.err(notice);

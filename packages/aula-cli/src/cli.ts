#!/usr/bin/env node
// `aula`: storyboard-first narrated aula videos. Every command takes a folder argument (the
// root), and reads the entry module that its `aula.json` names: a video or a series (`tokens` takes it only to read the
// texts with the lexicon of the video). Pass `.` for the current folder. This entry point builds the capabilities once
// and runs one command.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, watch } from "node:fs";
import module from "node:module";
import net from "node:net";
import { Worker } from "node:worker_threads";
import * as fs from "node:fs/promises";
import os from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

import type { ResolvedVideo } from "@beff/aula";
import type { PoolCapability } from "aula-project";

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
import type { Args } from "./args.ts";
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
const { refuseLanguageFolder, tokensFor } = await import("./tokens.ts");
const { DEFAULT_NARRATION_LANGUAGE, isNarrationLanguage } = await import("aula-engine");

// A closed output pipe (`aula preview … | head -1`) does not stop the work: the command
// finishes and writes its files. Its later output goes nowhere.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
});

// The interface is made only when `tokens` reads it: made before the folder is loaded, the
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
const { checkOptions, folderArgs, noticeOption, refuseNotRoot, run, siteOptions, voiceOption, webOptions } =
  await import("./run.ts");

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
const cueTimes = Capabilities.create<CueTimesCapability>({
  cueTimes:
    install < 0
      ? timeEachCue
      : keptCueTimes(
          base,
          join(here.slice(0, install), "node_modules", ".cache", "aula", "cues"),
          await cliVersion(base, PACKAGE),
        ),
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

/** The working directory: the CLI names files from it. */
const cwd = process.cwd();

async function main(argv: readonly string[]): Promise<number> {
  const line = commandLine(argv);
  if (line.kind === "print") {
    // With no command, the list of the commands is an error: a call with nothing to do.
    if (line.error) capabilities.log.err(line.text);
    else capabilities.log.out(line.text);
    return line.error ? 1 : 0;
  }
  if (line.kind === "version") {
    capabilities.log.out(await cliVersion(capabilities, PACKAGE));
    return 0;
  }
  const { command, args } = line;
  // A command that narrates starts one worker at once: its load overlaps the start of the command.
  if (NARRATES.has(command)) narrator.warm();
  if (command === "web") {
    const options = webOptions(cwd, args);
    await refuseNotRoot(capabilities, cwd, command, options.root, args);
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
    await refuseNotRoot(capabilities, cwd, command, options.folder, args);
    // The checks of `aula check` on the videos of the site first: an error means no site (ADR 10).
    const { checkRoot } = await import("./commands.ts");
    if (!(await checkRoot(capabilities, cwd, options.folder, [], false, options.includeDrafts ?? false))) return 1;
    return (await site(Capabilities.extend(capabilities, hosted), options)) ? 0 : 1;
  }
  if (command === "check") {
    const { checkRoot } = await import("./commands.ts");
    const options = checkOptions(cwd, args);
    await refuseNotRoot(capabilities, cwd, command, options.root, args);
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
    // With a folder, the texts are read with the lexicon of its video, in its language: a test of a
    // reading. --language takes no folder: the phonemes are the language's own, not the lexicon's.
    // The flag's choices are the declared languages other than the default (args.ts), so a given
    // tag is one of them; the guard is the registry lookup, not a branch on a tag.
    const [folder] = args.positional;
    const given = args.values.get("--language");
    refuseLanguageFolder(folder, given);
    if (given != null) {
      const language = isNarrationLanguage(given) ? given : DEFAULT_NARRATION_LANGUAGE;
      return (await tokens(capabilities, tokensFor(language, {}), readLines())) ? 0 : 1;
    }
    if (folder != null) await refuseNotRoot(capabilities, cwd, command, resolve(cwd, folder), args);
    const video = folder == null ? undefined : await pickVideo(args, command, resolve(cwd, folder));
    const read = tokensFor(video?.language ?? DEFAULT_NARRATION_LANGUAGE, video?.theme.narration.lexicon ?? {});
    return (await tokens(capabilities, read, readLines())) ? 0 : 1;
  }
  // The commands of one video: the video of the folder, or `--video <id>` of its series.
  const { folder: root, rest: after } = folderArgs(cwd, args);
  await refuseNotRoot(capabilities, cwd, command, root, args);
  const picked = await pickVideo(args, command, root);
  return (await run(capabilities, cwd, command, picked, after, args.flags, args.values)) ? 0 : 1;
}

/** The one video of a command: the video of the folder `root`, or `--video <id>` of its series,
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

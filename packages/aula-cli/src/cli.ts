#!/usr/bin/env node
// `aula`: storyboard-first narrated aula videos. Every command reads the entry module that the
// `aula.json` of the root (the current folder, or `--root`) names: a video or a series (`tokens`
// reads it only with `--video`). This entry point builds the capabilities once and runs one command.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, watch } from "node:fs";
import * as fs from "node:fs/promises";
import module from "node:module";
import net from "node:net";
import { Worker } from "node:worker_threads";
import os from "node:os";
import { basename, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

import type { LazyVideo } from "@beff/aula";
import type { Capabilities as Bag } from "@beff/diy";
import type { AssetsCapability, RunStorageCapability, TexCapability } from "aula-engine";
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import type { FsCapability } from "aula-voice/node";
import type { PoolCapability } from "aula-project";
import type { RunCommandCapability } from "aula-project/node";

import type {
  CueGroupCapability,
  CueTimesCapability,
  EnvCapability,
  FreeMemoryCapability,
  HostedFilesCapability,
  LoadUserModuleCapability,
  MusicCapability,
  NarratorCapability,
  SourceMapsCapability,
  SpawnCapability,
  ThreadCapability,
  WatchCapability,
} from "./capabilities.ts";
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
const { hostedFileBytes, hostedBytes, musicStemSamples, pooledNarrators } = await import("./aula-voice.ts");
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

// The output of this run (run-log.ts). It is declared first, so it is closed last: the held
// notices are the last lines of the run, after the error of a failed command.
const { runLog } = await import("./run-log.ts");
using output = runLog(
  (text) => process.stdout.write(text),
  (text) => process.stderr.write(text),
);

const { diagnosticsOf, engine: engineOf, Lazy, memoryStorage, planned } = await import("aula-engine");
const { packagedFiles, requireTex } = await import("aula-engine/node");
const { loadUserModule } = await import("./load-user.ts");
const { sourceMaps } = await import("aula-video");

// The values of this run: the engine, the module hooks of the user's code, and the files of
// `aula web`. They close when the command ends, after the worker pool.
await using runStorage = memoryStorage();
// The local lazies of a command.
await using lazies = Lazy.scope();
const nodeFs = { ...fs, existsSync, statSync, readFileSync };
// The narrators of each voice and the taggers have their files in the asset cache (`AULA_CACHE`,
// or ~/.cache/aula/assets). The tagger of each language loads on its first use only.
const cache = assetCache(process.env, os.homedir());
const base: Bag<
  | AssetsCapability
  | ClockCapability
  | EnvCapability
  | FreeMemoryCapability
  | FsCapability
  | RunStorageCapability
  | LoadUserModuleCapability
  | LogCapability
  | SourceMapsCapability
  | SpawnCapability
  | TexCapability
  | ThreadCapability
> = Capabilities.create<
  | AssetsCapability
  | ClockCapability
  | EnvCapability
  | FreeMemoryCapability
  | FsCapability
  | RunStorageCapability
  | LoadUserModuleCapability
  | LogCapability
  | SourceMapsCapability
  | SpawnCapability
  | TexCapability
  | ThreadCapability
>({
  runStorage,
  log: output.log,
  fs: nodeFs,
  // aula's own files: its packages, and the hosted files (the taggers') in the asset cache.
  assets: {
    ...packagedFiles((url) => nodeFs.readFile(url)),
    hosted: (file) => hostedBytes(base, fetch, cache, file),
  },
  tex: { sync: requireTex },
  loadUserModule: loadUserModule({ runStorage }),
  sourceMaps: sourceMaps(),
  clock: {
    now: () => performance.now(),
    wall: () => Date.now(),
    timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)),
    pause: () => new Promise((done) => setImmediate(done)),
    after: (seconds, then) => {
      const timeout = setTimeout(then, seconds * 1000);
      return { [Symbol.dispose]: () => clearTimeout(timeout) };
    },
  },
  env: { variables: process.env, temp: os.tmpdir(), parallelism: sizedWorkers.size },
  spawn,
  thread: (entry, options) => new Worker(entry, options),
  freeMemory: () => os.freemem(),
});

const { printDiagnostics } = await import("./problems.ts");
const { host, loadEntry } = await import("./video.ts");
const { commandLine } = await import("./args.ts");
const { checkOptions, noticeOption, rootOf, run, siteOptions, voiceOption, webOptions } = await import("./run.ts");

// The worker pool of this process: up to one worker thread for each core, started by need, each
// one only when the free memory holds it now.
// The cues of the narration and the chapters of a render are its tasks. It closes when the command ends, also after an error (`await using`).
await using workerPool = nodePool(base, base.env.parallelism, POOL_WORKER, sizedWorkers.cores);
// The narrators of each voice, one cue for each task of the pool. Each worker loads a voice on its
// first cue of that voice.
// The result of timing each cue, kept between runs of one aula install: in
// node_modules/.cache/aula/cues of the install (this file is under its node_modules folder). A
// source checkout of aula (this file is not under node_modules) keeps nothing: its code changes
// under the same install.
const here = fileURLToPath(import.meta.url);
const install = here.indexOf(`${sep}node_modules${sep}`);
const { cliVersion } = await import("./package.ts");
// The downloads of the asset cache connect to one address of the host, in the order of the
// system's resolver (which puts IPv4 first on a host with no global IPv6 address). Node's default
// tries each address of the host for 250 ms (happy eyeballs), on a timer of this event loop: while
// `check` keeps the loop busy for more than 250 ms at a time, each attempt "times out" though its
// connection is made, and the download fails with ETIMEDOUT (the cold web caches of CI, where IPv6
// is unreachable).
net.setDefaultAutoSelectFamily(false);
const pooled = Capabilities.extend(
  base,
  Capabilities.create<CueTimesCapability | PoolCapability>({
    pool: workerPool,
    cueTimes:
      install < 0
        ? timeEachCue
        : keptCueTimes(
            base,
            join(here.slice(0, install), "node_modules", ".cache", "aula", "cues"),
            await cliVersion(base, PACKAGE),
          ),
  }),
);
const narrator = pooledNarrators(pooled, fetch, cache);
const capabilities = Capabilities.extend(
  pooled,
  Capabilities.create<CueGroupCapability | MusicCapability | NarratorCapability>({
    narrator,
    cueGroup: () => narrator.group(),
    music: (files) => musicStemSamples(base, fetch, cache, files),
  }),
);

/** The commands that narrate (or time the narration): their first tasks are cues. */
const NARRATES = new Set(["check", "site", "preview", "export", "timeline"]);

/** The commands that print the out-of-date notice (#1651). */
const NOTICES = new Set(["check", "timeline", "preview", "export", "site", "web"]);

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
  // With --json, an error that stops the command, from here on, is one JSON object on stdout, not
  // text. Arguments that do not parse print text: there, --json is not known.
  if (!args.flags.has("--json")) return await start(command, args);
  const { runJson } = await import("./problems.ts");
  return await runJson(capabilities, cwd, basename(rootOf(cwd, args)), () => start(command, args));
}

/** Runs the command `command` with its arguments `args` after the checks of the version: the
 * exit code. */
async function start(command: CommandName, args: Args): Promise<number> {
  const version = await cliVersion(capabilities, PACKAGE);
  const { oneVersion, outOfDate, refreshLatest } = await import("aula-project/node");
  // The cache file of the latest version. A source checkout of aula has no install: it has no
  // cache file, and it asks nothing.
  const latest =
    install < 0 || !NOTICES.has(command)
      ? undefined
      : join(here.slice(0, install), "node_modules", ".cache", "aula", "update.json");
  // The out-of-date notice is held before the command starts: it prints last, also after an error.
  const outdated = latest == null ? undefined : await outOfDate(capabilities, latest, version);
  if (outdated != null) output.notice(outdated);
  // `install` puts the three aula packages at one version: it runs on any versions.
  if (command === "install") return installAula(rootOf(cwd, args), version, args.flags.has("--dry-run"));
  // The three aula packages have one version, or the command does not run (ADR 15).
  await oneVersion(capabilities, rootOf(cwd, args), version);
  // A command that narrates starts one worker at once: its load overlaps the start of the command.
  if (NARRATES.has(command)) await narrator.warm();
  if (latest == null) return runCommand(command, args);
  // `web` runs until it is stopped: its notice prints before it serves.
  if (command === "web") output.flush();
  // The request of the latest version runs next to the command, and ends when the command ends.
  const ended = new AbortController();
  const [code] = await Promise.all([
    runCommand(command, args).finally(() => ended.abort()),
    refreshLatest(capabilities, fetch, Date.now(), latest, ended.signal),
  ]);
  return code;
}

/** Installs aula at `version` in `folder` (`aula install`): it prints each step that was done (or
 * would be done, with `dryRun`), and throws an error for each step that failed. */
async function installAula(folder: string, version: string, dryRun: boolean): Promise<number> {
  const project = await import("aula-project/node");
  const { runShown } = await import("./process.ts");
  const { Problems } = await import("aula-engine");
  const installed = await project.install(
    Capabilities.extend(
      capabilities,
      Capabilities.create<RunCommandCapability>({
        runCommand: (command, commandArgs, folderOf) => runShown(capabilities, command, commandArgs, folderOf),
      }),
    ),
    folder,
    version,
    dryRun,
  );
  for (const line of installed.lines) capabilities.log.out(line);
  if (installed.failed.length > 0) throw new Problems([...installed.failed]);
  return 0;
}

/** Runs the command `command` with its arguments `args`: the exit code. */
async function runCommand(command: CommandName, args: Args): Promise<number> {
  if (command === "web") {
    const options = webOptions(cwd, args);
    const { serve } = await import("./web/server.ts");
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
    // The server watches the folders of the files that the page reads, and serves the hosted files
    // of the site from the asset cache.
    const web = Capabilities.create<HostedFilesCapability | WatchCapability>({
      hostedFiles: (files) => hostedFileBytes(base, fetch, cache, files),
      watch: (folder, changed) => {
        // A folder that is not there is not watched.
        if (!existsSync(folder)) return { close: () => undefined };
        const watcher = watch(folder, (_event, file) => changed(file == null ? folder : join(folder, file)));
        // The folder went away: any of its modules may have changed.
        watcher.on("error", () => changed(folder));
        return watcher;
      },
    });
    await serve(Capabilities.extend(capabilities, web), { ...options, stop: stop.signal });
    return 0;
  }
  if (command === "site") {
    const { site } = await import("./site.ts");
    const hosted = Capabilities.create<HostedFilesCapability>({
      hostedFiles: (files) => hostedFileBytes(base, fetch, cache, files),
    });
    const options = siteOptions(cwd, args);
    // The checks of `aula check` on the videos of the site first: an error means no site (ADR 10).
    const { checkRoot } = await import("./commands.ts");
    const includeDrafts = options.includeDrafts ?? false;
    if (!(await checkRoot(capabilities, cwd, options.folder, [], false, includeDrafts, null, true))) return 1;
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
      return (await tokens(capabilities, tokensFor(capabilities, requiredLanguage(given), {}), readLines())) ? 0 : 1;
    // The lexicon and the language of the video only: no chapter loads.
    const video = await pickVideo(args, command, rootOf(cwd, args));
    const read = tokensFor(capabilities, video.language, video.theme.narration.lexicon);
    return (await tokens(capabilities, read, readLines())) ? 0 : 1;
  }
  // The commands of one video: the video of the root, or `--video <id>` of its series.
  const root = rootOf(cwd, args);
  const picked = await pickVideo(args, command, root);
  // Its chapters load one time, here: a lazy of the scope of the run (ADR 17). A command about
  // some chapters loads only their modules.
  const { resolveChapters } = await import("@beff/aula");
  const { targetChapters } = await import("aula-video");
  // `preview` takes its out folder first.
  const targets = command === "preview" ? args.positional.slice(1) : args.positional;
  const only =
    command === "export" ? null : targetChapters(await engineOf(capabilities), picked, targets, command === "preview");
  const video = await lazies.async(() => resolveChapters(picked, only))();
  return (await run(capabilities, cwd, root, command, video, args.positional, args.flags, args.values)) ? 0 : 1;
}

/** The one video of a command: the video of the root `root`, or `--video <id>` of its series,
 * resolved for the run's `--voice` and `--notice` (#1461). Its chapters are not loaded. */
async function pickVideo(args: Args, command: string, root: string): Promise<LazyVideo> {
  const { isAulaVideo, recommendedVoice, resolveVideos, videoRun } = await import("@beff/aula");
  const { inputsOf } = await import("aula-project/node");
  const loaded = await loadEntry(capabilities, cwd, root);
  const given = voiceOption(args.values);
  const voice = given == null ? recommendedVoice : () => given;
  await using opened = await videoRun(capabilities);
  const { videos } = resolveVideos(loaded.entry, inputsOf(loaded, voice, noticeOption(args.values)));
  const video = args.values.get("--video");
  const engine = await engineOf(capabilities);
  const [picked] = planned(engine, () =>
    engine.engine.runVideos(
      {
        command,
        entry: relative(cwd, loaded.file),
        series: !isAulaVideo(loaded.entry),
        ...(video == null ? {} : { only: String(video) }),
        includeDrafts: args.flags.has("--include-drafts"),
        one: true,
      },
      videos.map(({ id, draft }) => ({ id, draft: draft ?? false })),
    ),
  );
  const found = videos.find((each) => each.id === picked?.id);
  if (found == null) throw new Error(`aula ${command}: the engine picked no video`);
  return found;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  // An error of a user module is at its line, from the working directory.
  const engine = await engineOf(capabilities);
  await printDiagnostics(capabilities, cwd, diagnosticsOf(engine, e, host(capabilities, engine, cwd)), (text) =>
    capabilities.log.err(text.trimEnd()),
  );
  process.exitCode = 1;
}

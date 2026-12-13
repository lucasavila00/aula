#!/usr/bin/env node
// `aula`: storyboard-first narrated aula videos. Every command takes a folder argument (the
// root), and reads its `index.ts`: a video or a series (`tokens` takes it only to read the
// texts with the lexicon of the video). Pass `.` for the current folder. This entry point builds the capabilities once
// and runs one command.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, watch } from "node:fs";
import module from "node:module";
import { Worker } from "node:worker_threads";
import * as fs from "node:fs/promises";
import os from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

import type { ResolvedVideo } from "@beff/aula-core";
import type { PoolCapability } from "@beff/aula-video/pool";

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
import type { FsCapability } from "@beff/aula-video/node";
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
const { assetCache, keptCueTimes, timeEachCue } = await import("@beff/aula-narration/node");
const { poolSize } = await import("@beff/aula-video/pool");
const { LOW_PRIORITY, nodePool, POOL_WORKER, physicalCores, WORKER_MEMORY } = await import("./pool-node.ts");

// aula runs at a low priority (nice 10, #1221), so the desktop and the other programs stay
// responsive. On Linux nice is per thread: each worker thread sets it too (pool-worker.ts). A
// process that already runs at a lower priority keeps it.
if (os.getPriority(0) < LOW_PRIORITY) os.setPriority(0, LOW_PRIORITY);
const { createRender } = await import("./render.ts");
const { aulaVoiceWeights, hostedFileBytes, musicStemBytes, musicStemSamples, pooledNarrators } =
  await import("./aula-voice.ts");
const { createTokens } = await import("./tokens.ts");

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

const { diagnosticsOf } = await import("@beff/aula-video");
const { printDiagnostics } = await import("./problems.ts");
const { host, loadIndex } = await import("./video.ts");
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
    const { portugueseTokens, refusePortugueseFolder, refuseSpanishFolder, spanishTokens } =
      await import("./tokens.ts");
    // With a folder, the texts are read with the lexicon of its video: a test of a reading.
    // --language pt-BR and --language es-419 take no folder: the phonemes are eSpeak NG's, not the
    // lexicon's.
    const [folder] = args.positional;
    const language = args.values.get("--language");
    refusePortugueseFolder(folder, language);
    refuseSpanishFolder(folder, language);
    if (language === "pt-BR") {
      return (await tokens(capabilities, portugueseTokens({}), readLines())) ? 0 : 1;
    }
    if (language === "es-419") {
      return (await tokens(capabilities, spanishTokens({}), readLines())) ? 0 : 1;
    }
    if (folder != null) await refuseNotRoot(capabilities, cwd, command, resolve(cwd, folder), args);
    const video = folder == null ? undefined : await pickVideo(args, command, resolve(cwd, folder), []);
    // A pt-BR folder reads Portuguese and an es-419 folder Spanish, each with its lexicon (#1429,
    // #1418); another folder, English.
    const read =
      video?.language === "pt-BR"
        ? portugueseTokens(video.theme.narration.lexicon)
        : video?.language === "es-419"
          ? spanishTokens(video.theme.narration.lexicon)
          : createTokens(video?.theme.narration.lexicon ?? {});
    return (await tokens(capabilities, read, readLines())) ? 0 : 1;
  }
  // The commands of one video: the video of the folder, or `--video <id>` of its series.
  const { folder: root, rest: after } = folderArgs(cwd, args);
  await refuseNotRoot(capabilities, cwd, command, root, args);
  const only = command === "preview" ? after.slice(1) : command === "timeline" ? after : [];
  const picked = await pickVideo(args, command, root, only);
  return (await run(capabilities, cwd, command, picked, after, args.flags, args.values)) ? 0 : 1;
}

/** The one video of a command: the video of the folder `root`, or `--video <id>` of its series,
 * resolved for the run's `--voice` and `--notice` (#1461). `only` are the chapter ids whose code
 * loads. */
async function pickVideo(args: Args, command: string, root: string, only: readonly string[]): Promise<ResolvedVideo> {
  const { isAulaSeries, recommendedVoice, resolveVideos } = await import("@beff/aula-core");
  const { oneVideo } = await import("@beff/aula-video");
  const { inputsOf } = await import("@beff/aula-video/node");
  const loaded = await loadIndex(capabilities, cwd, root, only);
  const given = voiceOption(args.values);
  const voice = given == null ? recommendedVoice : () => given;
  const { videos } = resolveVideos(loaded.entry, inputsOf(loaded, voice, noticeOption(args.values)));
  const video = args.values.get("--video");
  return oneVideo(videos, {
    command,
    folder: relative(cwd, root) || ".",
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

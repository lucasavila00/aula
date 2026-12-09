#!/usr/bin/env node
// `aula`: storyboard-first narrated aula videos. Every command except `tokens` takes a folder
// argument (the root), and reads its `index.ts`: a video or a series. Pass `.` for the current
// folder. This entry point builds the capabilities once
// and runs one command.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, watch } from "node:fs";
import { Worker } from "node:worker_threads";
import * as fs from "node:fs/promises";
import os from "node:os";
import { relative } from "node:path";
import { createInterface } from "node:readline";

import { Capabilities } from "@beff/diy";
import { assetCache } from "@beff/aula-narration/node";
import { type PoolCapability, poolSize } from "@beff/aula-project/pool";

import type {
  ClockCapability,
  EnvCapability,
  FsCapability,
  HostedFilesCapability,
  LogCapability,
  MusicCapability,
  MusicFilesCapability,
  NarratorCapability,
  RenderCapability,
  SpawnCapability,
  ThreadCapability,
  WatchCapability,
  WeightsCapability,
} from "./capabilities.ts";
import { nodePool, physicalCores, WORKER_MEMORY } from "./pool-node.ts";
import { createRender } from "./render.ts";
import { aulaVoiceWeights, hostedFileBytes, musicStemBytes, musicStemSamples, pooledNarrators } from "./aula-voice.ts";
import { createTokens } from "./tokens.ts";

// A closed output pipe (`aula preview … | head -1`) does not stop the work: the command
// finishes and writes its files. Its later output goes nowhere.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
});

/** The size of the worker pool, and the jobs at once of a series check: one for each core that
 * this process may use, and not more than the free memory holds (`poolSize`). */
function workers(): number {
  const available = os.availableParallelism();
  const cpuinfo = existsSync("/proc/cpuinfo") ? readFileSync("/proc/cpuinfo", "utf8") : "";
  const cores = Math.min(available, physicalCores(cpuinfo) ?? available);
  return poolSize(cores, os.freemem(), WORKER_MEMORY);
}

const base = Capabilities.create<ClockCapability | EnvCapability | FsCapability | LogCapability | SpawnCapability>({
  clock: { now: () => performance.now(), timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)) },
  env: { variables: process.env, temp: os.tmpdir(), parallelism: workers() },
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: {
    out: (line) => process.stdout.write(`${line}\n`),
    write: (text) => process.stdout.write(text),
    err: (line) => process.stderr.write(`${line}\n`),
  },
  spawn,
});

const { diagnosticsOf, printDiagnostics } = await import("./problems.ts");
const { host, loadIndex } = await import("./project.ts");
const { USAGE, checkOptions, folderArgs, isHelp, optionsOf, parse, run, siteOptions, webOptions } =
  await import("./run.ts");

// The worker pool of this process: up to one worker thread for each core, started by need.
// The cues of the narration and the chapters of a render are its tasks, and so are the projects of
// a series check. It closes when the command ends, also after an error (`await using`).
await using workerPool = nodePool(
  Capabilities.extend(
    base,
    Capabilities.create<ThreadCapability>({ thread: (entry, options) => new Worker(entry, options) }),
  ),
  base.env.parallelism,
);
const pool = Capabilities.create<PoolCapability>({ pool: workerPool });
const render = createRender(pool);
// The narrators of each voice, one cue for each task of the pool. Their files are in the asset
// cache (`AULA_CACHE`, or ~/.cache/aula/assets), and each worker loads a voice on its first cue of
// that voice.
const cache = assetCache(process.env, os.homedir());
const narrator = pooledNarrators(Capabilities.extend(base, pool), fetch, cache);
const capabilities = Capabilities.extend(
  base,
  Capabilities.extend(
    pool,
    Capabilities.create<MusicCapability | NarratorCapability | RenderCapability>({
      narrator,
      render,
      music: musicStemSamples(base, fetch, cache),
    }),
  ),
);

/** The commands that narrate (or time the narration): their first tasks are cues. */
const NARRATES = new Set(["check", "site", "preview", "export", "script", "timeline"]);

/** The working directory: the CLI names files from it. */
const cwd = process.cwd();

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || isHelp(command)) {
    capabilities.log.out(USAGE);
    return 0;
  }
  const args = parse(rest, optionsOf(command));
  // A command that narrates starts one worker at once: its load overlaps the start of the command.
  if (NARRATES.has(command)) narrator.warm();
  if (command === "web") {
    const options = webOptions(cwd, args);
    const { serve } = await import("./web/server.ts");
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
    // The server watches the folders of the files that the page reads, and serves aula-voice's
    // weight file from the model cache.
    const web = Capabilities.create<HostedFilesCapability | MusicFilesCapability | WatchCapability | WeightsCapability>(
      {
        weights: aulaVoiceWeights(base, fetch, cache),
        musicFiles: musicStemBytes(base, fetch, cache),
        hostedFiles: hostedFileBytes(base, fetch, cache),
        watch: (folder, changed) => {
          // A folder that is not there is not watched.
          if (!existsSync(folder)) return { close: () => undefined };
          const watcher = watch(folder, () => changed());
          // The folder went away: any of its modules may have changed.
          watcher.on("error", () => changed());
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
    return (await site(Capabilities.extend(capabilities, hosted), siteOptions(cwd, args))) ? 0 : 1;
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
      capabilities.pool,
      options.voice,
    ))
      ? 0
      : 1;
  }
  if (command === "tokens") {
    const { tokens, tokensArgs } = await import("./commands.ts");
    tokensArgs(args.positional);
    const tokensOf = createTokens();
    return (await tokens(capabilities, tokensOf, createInterface({ input: process.stdin, crlfDelay: Infinity })))
      ? 0
      : 1;
  }
  // The commands of one video: the video of the folder, or `--video <id>` of its series.
  const { folder: root, rest: after } = folderArgs(cwd, command, args);
  const only = command === "preview" ? after.slice(1) : command === "timeline" || command === "script" ? after : [];
  const { isSeriesDefinition, seriesVideos } = await import("@beff/aula-core");
  const { oneVideo } = await import("@beff/aula-project");
  const entry = await loadIndex(capabilities, cwd, root, only);
  const video = args.values.get("--video");
  const { project } = oneVideo(
    seriesVideos(entry).videos.map((each) => ({ ...each, name: each.project.id, draft: each.project.draft })),
    {
      command,
      folder: relative(cwd, root) || ".",
      series: isSeriesDefinition(entry),
      video: video === undefined ? undefined : String(video),
      includeDrafts: args.flags.has("--include-drafts"),
    },
  );
  return (await run(capabilities, cwd, command, project, after, args.flags, args.values)) ? 0 : 1;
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

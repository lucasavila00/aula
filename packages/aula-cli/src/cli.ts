#!/usr/bin/env node
// `aula`: storyboard-first narrated aula videos. Every command reads the entry module that the
// `aula.json` of the repository (the current folder, or `--repository`) names: a video or a series (`tokens`
// reads it only with `--video`). This entry point builds the capabilities once and runs one command.

import { spawn } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from "node:fs";
import * as fs from "node:fs/promises";
import module from "node:module";
import net from "node:net";
import { Worker } from "node:worker_threads";
import os from "node:os";
import { basename, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

import type { LazyVideo } from "@beff/aula";
import type {
  AssetsCapability,
  Diagnostic,
  Either,
  PinnedFile,
  RunStorageCapability,
  TexCapability,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { Narrators, PhononCapability, NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import type { SpawnCapability } from "aula-project/node";

import type { EnvCapability, HostedFilesCapability, ThreadCapability, WatchCapability } from "./capabilities.ts";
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
const { physicalCores } = await import("aula-project");
const { assetCache, hostedBytes, hostedFiles, requirePhonon } = await import("aula-voice/node");
const { LOW_PRIORITY } = await import("./pool-node.ts");

// aula runs at a low priority (nice 10, #1221), so the desktop and the other programs stay
// responsive. On Linux nice is per thread: each worker thread sets it too (pool-worker.ts). A
// process that already runs at a lower priority keeps it.
if (os.getPriority(0) < LOW_PRIORITY) os.setPriority(0, LOW_PRIORITY);
const { pooledNarrators } = await import("./aula-voice.ts");
const { tokensFor } = await import("./tokens.ts");

// A closed output pipe (`aula preview … | head -1`) does not stop the work: the command
// finishes and writes its files. Its later output goes nowhere.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
});

// The interface is made only when `tokens` reads it: made before the repository is loaded, the
// piped stdin would run out and close before a line is read.
function readLines(): ReturnType<typeof createInterface> {
  return createInterface({ input: process.stdin, crlfDelay: Infinity });
}

/** The cores that this process may use: the worker pool has one worker for each, at most. */
function cores(): number {
  const available = os.availableParallelism();
  const cpuinfo = existsSync("/proc/cpuinfo") ? readFileSync("/proc/cpuinfo", "utf8") : "";
  return Math.min(available, physicalCores(cpuinfo) ?? available);
}

// The output of this run (run-log.ts). It is declared first, so it is closed last: the held
// notices are the last lines of the run, after the error of a failed command.
const { runLog } = await import("./run-log.ts");
using output = runLog(
  (text) => process.stdout.write(text),
  (text) => process.stderr.write(text),
  process.stderr.isTTY,
);

const { diagnosticsOf, fault, getCatalogMemoized, getEngineMemoized, memoryStorage, once, planned, Problems, settled } =
  await import("aula-engine");
const { packagedFiles, requireTex } = await import("aula-engine/node");

// The values of this run: the engine, the worker pool, the bundled repositories and the files of
// `aula web`. They close when the command ends, also after an error, last made first.
await using runStorage = memoryStorage();
const nodeFs = {
  ...fs,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
};
// The narrators of each voice and the taggers have their files in the asset cache (`AULA_CACHE`,
// or ~/.cache/aula/assets), and the kept cue times are in its `cues` folder. The tagger of each
// language loads on its first use only.
const cache = assetCache(process.env, os.homedir());
const here = fileURLToPath(import.meta.url);
const install = here.indexOf(`${sep}node_modules${sep}`);
const { cliVersion } = await import("./package.ts");
// The downloads of the asset cache try each address of the host, in the order of the system's
// resolver, as a browser does (happy eyeballs): `localhost` of an aula-cloud dev install is ::1
// first, where it may not listen. Node gives each attempt 250 ms by default, on a timer of this
// event loop: while `check` keeps the loop busy for more than 250 ms at a time, each attempt "times
// out" though its connection is made, and the download fails with ETIMEDOUT (the cold web caches of
// CI, where IPv6 is unreachable). So each attempt has 5 s; a refused address moves on at once.
net.setDefaultAutoSelectFamilyAttemptTimeout(5000);

/** The narrators of each voice on the worker pool, one cue for each task of the pool. Each worker
 * loads a voice on its first cue of that voice. */
const getPooledNarratorsMemoized = (): Narrators =>
  once(capabilities, "pooledNarrators", () => pooledNarrators(capabilities, cache, join(cache, "cues")));

/** The capabilities of the CLI: the effects of its commands and of its worker pool. */
type CliCapability =
  | AssetsCapability
  | ClockCapability
  | EnvCapability
  | FsCapability
  | HostedFilesCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | PhononCapability
  | RunStorageCapability
  | SpawnCapability
  | TexCapability
  | ThreadCapability
  | WatchCapability;

/** The hosted files of the asset cache, from aula's host or from the aula-cloud install of the
 * run (`getCloud`), with `capabilities`. */
async function hosted(file: PinnedFile): Promise<Either<string, Uint8Array>> {
  const { getCloud } = await import("./cloud.ts");
  return hostedBytes(capabilities, cache, await getCloud(capabilities), file);
}

const capabilities = Capabilities.create<CliCapability>({
  runStorage,
  log: output.log,
  fs: nodeFs,
  // aula's own files: its packages, and the hosted files (the taggers') in the asset cache.
  assets: {
    ...packagedFiles((url) => nodeFs.readFile(url)),
    hosted,
  },
  http: (url, init) =>
    fetch(url, {
      ...(init?.headers == null ? {} : { headers: init.headers }),
      ...(init?.method == null ? {} : { method: init.method }),
      ...(init?.body == null ? {} : { body: init.body }),
    }),
  phonon: requirePhonon,
  tex: { sync: requireTex },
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
  env: { variables: process.env, temp: os.tmpdir(), cores: cores(), freeMemory: () => os.freemem() },
  spawn,
  thread: (entry, options) => new Worker(entry, options),
  narrator: {
    of: (voice, language) => getPooledNarratorsMemoized().of(voice, language),
    files: (voice, language) => getPooledNarratorsMemoized().files(voice, language),
  },
  // The hosted files of a site, from the asset cache: `aula web` serves them and `aula site
  // --copy-assets` copies them.
  hostedFiles: (files): Promise<Uint8Array[]> => hostedFiles(capabilities, cache, files),
  // `aula web` watches the folders of the files that the page reads.
  watch: (folder, changed) => {
    // A folder that is not there is not watched.
    if (!existsSync(folder)) return { close: () => undefined };
    const watcher = watch(folder, (_event, file) => changed(file == null ? folder : join(folder, file)));
    // The folder went away: any of its modules may have changed.
    watcher.on("error", () => changed(folder));
    return watcher;
  },
});

const { host } = await import("./video.ts");
const { selectVideo, withRepository } = await import("./workspace-load.ts");
const { commandLine } = await import("./args.ts");
const { checkOptions, cloudBuildOptions, diffOptions, repositoryOf, run, siteOptions, webOptions } =
  await import("./run.ts");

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
  // `aula cloud-build --contracts` reads no repository and needs no engine: it prints the numbers.
  if (command === "cloud-build" && args.flags.has("--contracts")) {
    const { CLOUD_CONTRACTS } = await import("./cloud-build.ts");
    capabilities.log.out(CLOUD_CONTRACTS.join("\n"));
    return 0;
  }
  // With --json, an error that stops the command, from here on, is one JSON object on stdout, not
  // text. Arguments that do not parse print text: there, --json is not known.
  if (!args.flags.has("--json")) return await start(command, args);
  const { runJson } = await import("./problems.ts");
  return await runJson(capabilities, cwd, basename(repositoryOf(cwd, args)), () => start(command, args));
}

/** Runs the command `command` with its arguments `args` after the checks of the version: the
 * exit code. */
async function start(command: CommandName, args: Args): Promise<number> {
  const engine = await getEngineMemoized(capabilities);
  const plan = engine.engine.planCommand(command);
  const version = await cliVersion(capabilities, PACKAGE);
  const { oneVersion, refreshLatest } = await import("aula-project/node");
  // `install` puts the three aula packages at one version: it runs on any versions.
  if (!plan.checksVersion) return installAula(repositoryOf(cwd, args), version, args.flags.has("--dry-run"));
  // The hosted files of the command come from the aula-cloud install of its repository, when its
  // aula.json names one.
  const { startCloud } = await import("./cloud.ts");
  await startCloud(capabilities, cwd, repositoryOf(cwd, args));
  // The cache file of the latest version. A source checkout of aula has no install: it has no
  // cache file, and it asks nothing.
  const latest =
    install < 0 ? undefined : join(here.slice(0, install), "node_modules", ".cache", "aula", "update.json");
  // The out-of-date notice is held before the command starts: it prints last, also after an error.
  const outdated = latest == null ? undefined : engine.engine.updateNotice(command, latest, version);
  if (outdated != null) output.notice(outdated);
  // The three aula packages have one version, or the command does not run (ADR 15).
  await oneVersion(capabilities, repositoryOf(cwd, args), version);
  // A command that narrates starts the voice of the language of its repository at once: its load
  // overlaps the load of the videos. An error of the repository is the load's to give.
  if (plan.narrates) void startVoice(repositoryOf(cwd, args));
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

/** Starts the voice of the language that the `aula.json` of `folder` declares
 * (`Narrators.files`): one worker of the pool loads aula-voice of that language. */
async function startVoice(folder: string): Promise<void> {
  const { getDeclaredRepositoryMemoized } = await import("aula-project/node");
  const declared = await settled(getDeclaredRepositoryMemoized(capabilities, cwd, folder));
  if (declared._tag === "Left" || declared.right == null) return;
  const { defaultVoice } = await getCatalogMemoized(capabilities);
  await settled(capabilities.narrator.files(defaultVoice, declared.right.language));
}

/** Installs aula at `version` in `folder` (`aula install`): it prints each step that was done (or
 * would be done, with `dryRun`), and throws an error for each step that failed. */
async function installAula(folder: string, version: string, dryRun: boolean): Promise<number> {
  const project = await import("aula-project/node");
  const installed = await project.install(capabilities, folder, version, dryRun);
  for (const line of installed.lines) capabilities.log.out(line);
  if (installed.failed.length > 0) throw new Problems([...installed.failed]);
  return 0;
}

/** Runs the command `command` with its arguments `args`: the exit code. */
async function runCommand(command: CommandName, args: Args): Promise<number> {
  const engine = await getEngineMemoized(capabilities);
  const plan = engine.engine.planCommand(command);
  if (command === "cloud-build") {
    const { cloudBuild } = await import("./cloud-build.ts");
    const options = cloudBuildOptions(cwd, args);
    return (await cloudBuild(capabilities, cwd, repositoryOf(cwd, args), options)) ? 0 : 1;
  }
  if (command === "web") {
    const options = webOptions(cwd, args);
    const { serve } = await import("./web/server.ts");
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
    await serve(capabilities, { ...options, stop: stop.signal });
    return 0;
  }
  if (command === "site") {
    const { site } = await import("./site.ts");
    const options = siteOptions(cwd, args);
    // The checks of `aula check` on the videos of the site first: an error means no site (ADR 10).
    if (plan.checksVideos) {
      const { checkRepository } = await import("./commands.ts");
      const includeDrafts = options.includeDrafts ?? false;
      if (!(await checkRepository(capabilities, cwd, options.folder, [], false, includeDrafts, null, true))) return 1;
    }
    return (await site(capabilities, options)) ? 0 : 1;
  }
  if (command === "check") {
    const { checkRepository } = await import("./commands.ts");
    const options = checkOptions(cwd, args);
    return (await checkRepository(
      capabilities,
      cwd,
      options.repository,
      options.only,
      options.json,
      options.includeDrafts,
      options.video,
      undefined,
      options.snapshot,
    ))
      ? 0
      : 1;
  }
  if (command === "narrate") {
    const { narrateCloud } = await import("./cloud-narration.ts");
    const url = args.positional[0] ?? fault("aula narrate needs <url>");
    return (await narrateCloud(capabilities, cwd, repositoryOf(cwd, args), url)) ? 0 : 1;
  }
  if (command === "diff") {
    const { diffSnapshots } = await import("./commands.ts");
    const options = diffOptions(cwd, args);
    return (await diffSnapshots(capabilities, options.base, options.head)) ? 0 : 1;
  }
  if (command === "tokens") {
    const { tokens } = await import("./commands.ts");
    // With --video, the texts are read with the lexicon of that video, in its language: a test of a
    // reading. With no --video, --language gives the language, with no lexicon.
    const given = args.values.get("--language");
    const videoArg = args.values.get("--video");
    const language = given == null ? undefined : String(given);
    const videoId = videoArg == null ? undefined : String(videoArg);
    const chosen = planned(capabilities, () => engine.engine.tokensLanguage(language, videoId));
    if (videoId == null) {
      const read = tokensFor(capabilities, chosen ?? fault("aula tokens needs --language"), {});
      return (await tokens(capabilities, read, readLines())) ? 0 : 1;
    }
    // The lexicon and the language of the video only: no chapter loads.
    const repository = repositoryOf(cwd, args);
    const includeDrafts = args.flags.has("--include-drafts");
    const found = await withRepository(
      capabilities,
      cwd,
      repository,
      includeDrafts,
      { rules: true, folderLabel: relative(cwd, repository) || ".", command, only: videoId, one: true },
      async (built): Promise<Either<Diagnostic[], LazyVideo>> => ({
        _tag: "Right",
        right: selectVideo(built),
      }),
    );
    if (found._tag === "Left") throw new Problems(found.left);
    const video = found.right;
    const read = tokensFor(capabilities, video.language, video.theme.narration.lexicon);
    return (await tokens(capabilities, read, readLines())) ? 0 : 1;
  }
  // The commands of one video: the video of the repository, or `--video <id>` of its series.
  const repository = repositoryOf(cwd, args);
  const includeDrafts = args.flags.has("--include-drafts");
  const videoArg = args.values.get("--video");
  const found = await withRepository(
    capabilities,
    cwd,
    repository,
    includeDrafts,
    {
      rules: true,
      folderLabel: relative(cwd, repository) || ".",
      command,
      only: videoArg == null ? undefined : String(videoArg),
      one: true,
    },
    async (built): Promise<Either<Diagnostic[], boolean>> => {
      const picked = selectVideo(built);
      // Its chapters load one time, here: a lazy of the scope of the run (ADR 17). A command about
      // some chapters loads only their modules.
      const { resolveChapters } = await import("@beff/aula");
      const { targetChapters } = await import("aula-video");
      // `preview` takes its out folder first.
      const targets = command === "preview" ? args.positional.slice(1) : args.positional;
      const only = command === "export" ? null : targetChapters(capabilities, picked, targets, command === "preview");
      const video = await resolveChapters(picked, only);
      const ok = await run(
        capabilities,
        cwd,
        repository,
        command,
        video,
        args.positional,
        args.flags,
        args.values,
        built.host,
      );
      return { _tag: "Right", right: ok };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right ? 0 : 1;
}

/** Runs the CLI in the run of its capabilities: print and version need no engine. */
async function runCli(): Promise<number> {
  const argv = process.argv.slice(2);
  const line = commandLine(argv);
  if (line.kind === "print" || line.kind === "version") return await main(argv);
  const { videoRun } = await import("@beff/aula");
  await using aulaRun = await videoRun(capabilities);
  try {
    return await main(argv);
  } catch (e) {
    // An error of a user module is at its line, from the working directory.
    const engine = await getEngineMemoized(capabilities);
    const text = engine.engine.renderDiagnostics(diagnosticsOf(capabilities, e, host(capabilities, cwd)));
    if (text !== "") capabilities.log.err(text.trimEnd());
    return 1;
  }
}

process.exitCode = await runCli();

// The commands of aula as one function (#2535): `run(args, host)` is `aula <args>`, with its output,
// its files and its exit code. It runs in a bare V8 context: scripts/build-bare.ts bundles it with no
// import of Node.
//
// It is an entry, as cli.ts is: it makes the bag of the run from what the host gives, and runs the
// same code (program.ts). The bundler is the browser build of esbuild-wasm, and the tasks of the worker
// pool run in this isolate (`isolateThread`).

import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm/esm/browser.js";

import {
  type AssetsCapability,
  fault,
  importTex,
  memoryStorage,
  once,
  type PinnedFile,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { packagedFiles } from "aula-engine/node";
import { type NarratorCapability, type Narrators, type PhononCapability, voiceNarrator } from "aula-voice";
import * as cueTask from "aula-voice/cue-task";
import { assetCache, CUE_TASK, type FsCapability, hostedBytes, hostedFiles } from "aula-voice/node";

import { commandLine, type Args, type CommandName } from "../args.ts";
import { pooledNarrators } from "../aula-voice.ts";
import type {
  DrawCapability,
  EnvCapability,
  FfmpegCapability,
  HostedFilesCapability,
  ListenCapability,
  RepositoryModulesCapability,
  ThreadCapability,
  WatchCapability,
} from "../capabilities.ts";
import { getCloud } from "../cloud.ts";
import { cliVersion, PACKAGE } from "../package.ts";
import { printInstall, runCommand, runLine, startCommand, withErrors } from "../program.ts";
import { runLog } from "../run-log.ts";
import { repositoryOf } from "../run.ts";
import { hostHttp } from "./host-http.ts";
import { hostFs } from "./host-fs.ts";
import type { Host } from "./host.ts";
import { isolateThread } from "./isolate-thread.ts";

/** The commands that this entry runs. */
const COMMANDS: readonly CommandName[] = [
  "build",
  "check",
  "dev",
  "diff",
  "export",
  "install",
  "narrate",
  "preview",
  "timeline",
  "tokens",
];

/** The scheme of the modules of `@beff/aula` and `@beff/aula-method` for the videos. */
const PROVIDED = "aula-provided:";

/** The packages that aula provides to the videos: the exports of each one, by its name. */
export type Provided = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** The capabilities of a run on a host. */
type HostCapability =
  | AssetsCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FfmpegCapability
  | FsCapability
  | HostedFilesCapability
  | HttpCapability
  | ListenCapability
  | LogCapability
  | NarratorCapability
  | PhononCapability
  | RepositoryModulesCapability
  | RunStorageCapability
  | TexCapability
  | ThreadCapability
  | WatchCapability;

/** The modules of the tasks of the pool: they are in this bundle. */
const TASKS: Readonly<Record<string, Record<string, unknown>>> = { [CUE_TASK.href]: { ...cueTask } };

/** The text of a module that gives the exports `names` of the provided package `name`. The entry
 * exports `provided`, so the videos and the commands have one engine. */
const providedModule = (name: string, names: readonly string[]): string =>
  [
    `import { provided } from ${JSON.stringify(import.meta.url)};`,
    `const from = provided[${JSON.stringify(name)}];`,
    ...names.map((one) => `export const ${one} = from.${one};`),
    "",
  ].join("\n");

/** Rejects when `ended` resolves. */
async function stopped(ended: Promise<void>): Promise<never> {
  await ended;
  throw new Error("the command ended");
}

/** Runs `aula <args>` on `host`: the exit code. */
export async function run(args: readonly string[], host: Host, provided: Provided): Promise<number> {
  const { cwd, home, temp, cores, terminal, variables, freeMemory } = host.env;
  using output = runLog(host.stdout, host.stderr, terminal);
  await using runStorage = memoryStorage();
  const fs = hostFs(host.fs, (bytes) => void crypto.getRandomValues(bytes));
  const http = hostHttp(host);
  const cache = assetCache(variables, home);
  const own = packagedFiles((url) => fs.readFile(url));
  const source = (url: string): string => {
    if (!url.startsWith(PROVIDED)) return fs.readFileSync(fileURLToPath(url), "utf8");
    const name = url.slice(PROVIDED.length);
    return providedModule(name, Object.keys(provided[name] ?? fault(`aula provides no ${name}`, "report it")));
  };
  const getPooledNarratorsMemoized = (): Narrators =>
    once(capabilities, "pooledNarrators", () => pooledNarrators(capabilities, cache, path.join(cache, "cues")));

  const capabilities: Capabilities<HostCapability> = Capabilities.create<HostCapability>({
    runStorage,
    fs,
    draw: {
      pictures: host.draw.pictures,
      firstFrame: host.draw.firstFrame,
      renderer: host.draw.renderer,
      // The job goes to the host as JSON, which has no typed array.
      clip: (job) =>
        host.draw.clip({
          ...job,
          frames: [...job.frames],
          captions: job.captions.map(({ from, to, over }) => ({
            from,
            to,
            commands: [...over.commands],
            geometry: [...over.geometry],
          })),
        }),
    },
    log: output.log,
    assets: {
      ...own,
      hosted: async (file: PinnedFile) => hostedBytes(capabilities, cache, await getCloud(capabilities), file),
    },
    hostedFiles: (files) => hostedFiles(capabilities, cache, files),
    http,
    listen: host.listen,
    watch: host.watch,
    phonon: async () => {
      const runtime = await import("phonon-tts/raw");
      // scripts/build-bare.ts puts the file of the build of `requirePhonon` (aula-voice) here.
      await runtime.default({ module_or_path: await own.wasm(new URL("phonon_tts_simd_bg.wasm", import.meta.url)) });
      return runtime;
    },
    ffmpeg: host.ffmpeg,
    tex: { async: importTex },
    repositoryModules: {
      folder: temp,
      provided: Object.fromEntries(Object.keys(provided).map((name) => [name, `${PROVIDED}${name}`])),
      load: (url) => host.importModule(url, source),
      esbuild: async () => {
        const wasmModule = await own.wasm(new URL("esbuild.wasm", import.meta.url));
        await esbuild.initialize({ wasmModule, worker: false });
        return esbuild;
      },
    },
    clock: {
      now: () => performance.now(),
      wall: () => Date.now(),
      timeout: () => fault("no command of this aula has a time limit", "report it"),
      // The workers run in this isolate: they go on at each `await`.
      pause: () => Promise.resolve(),
      after: (seconds, then) => {
        const timeout = setTimeout(then, seconds * 1000);
        return { [Symbol.dispose]: () => clearTimeout(timeout) };
      },
    },
    env: { variables, temp, cores, freeMemory },
    narrator: {
      of: (voice, language) => getPooledNarratorsMemoized().of(voice, language),
      files: (voice, language) => getPooledNarratorsMemoized().files(voice, language),
    },
    thread: () => isolateThread(worker, async (url) => TASKS[url] ?? fault(`no task module ${url}`, "report it")),
  });
  /** The bag of the tasks: a worker narrates itself, not on the pool. */
  const worker: Capabilities<HostCapability> = {
    ...capabilities,
    narrator: {
      of: (voice, language) => voiceNarrator(worker, voice, language),
      files: (voice, language) => getPooledNarratorsMemoized().files(voice, language),
    },
  };

  const start = async (command: CommandName, given: Args): Promise<number> => {
    if (!COMMANDS.includes(command))
      fault(`aula ${command} does not run in this aula yet`, "run it with @beff/aula-cli in Node");
    // `install` puts the three aula packages at one version: it runs on any versions.
    if (command === "install") {
      const version = await cliVersion(capabilities, PACKAGE);
      const { lines: done, failed } = host.install(repositoryOf(cwd, given), version, given.flags.has("--dry-run"));
      return printInstall(capabilities, {
        lines: [...done],
        failed: failed.map((one) => ({ severity: "error", stack: [], related: [], ...one })),
      });
    }
    return await startCommand(capabilities, cwd, command, given, {
      here: fileURLToPath(import.meta.url),
      output,
      fetchLatest: (url, ended) => Promise.race([http(url), stopped(ended)]),
      run: () => runCommand(capabilities, cwd, command, given, { lines, stopped: host.stopped }),
    });
  };
  async function* lines(): AsyncGenerator<string> {
    for (let line = await host.readLine(); line != null; line = await host.readLine()) yield line;
  }
  return await withErrors(capabilities, cwd, () => runLine(capabilities, cwd, commandLine(args), start));
}

// The commands of aula as one function (#2535): `run(args, host)` is `aula <args>`, with its output,
// its files and its exit code. It runs in a bare V8 context: scripts/build-bare.ts bundles it with no
// import of Node.
//
// It is an entry: it makes the bag of the run from what the host gives, and runs the
// same code (program.ts). The bundler is the browser build of esbuild-wasm.

import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm/esm/browser.js";

import {
  type Assets,
  type AssetsCapability,
  type EngineFilesCapability,
  fault,
  importTex,
  memoryStorage,
  once,
  type PinnedFile,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { SiteCapability } from "aula-project/program";
import { type NarratorCapability, type Narrators, type PhononCapability } from "aula-voice";
import { assetCache, type FsCapability, hostedBytes, hostedFiles } from "aula-voice/program";

import { commandLine, type Args, type CommandName } from "../args.ts";
import { keptNarrators } from "../aula-voice.ts";
import type {
  DrawCapability,
  EnvCapability,
  FfmpegCapability,
  HostedFilesCapability,
  RepositoryModulesCapability,
  TypeScript,
} from "../capabilities.ts";
import { getCloud } from "../cloud.ts";
import { cliVersion } from "../package.ts";
import { printInstall, runCommand, runLine, startCommand, withErrors } from "../program.ts";
import { runLog } from "../run-log.ts";
import { repositoryOf } from "../run.ts";
import { engineFiles } from "./engine-files.ts";
import { hostHttp } from "./host-http.ts";
import { hostFs } from "./host-fs.ts";
import type { Host } from "./host.ts";

/** The part of the WebAssembly API that aula uses: the types of this package have none. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

/** The scheme of the modules of `@beff/aula` and `@beff/aula-method` for the videos. */
const PROVIDED = "aula-provided:";

/** The packages that aula provides to the videos: the exports of each one, by its name. */
export type Provided = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** The capabilities of a run on a host. */
type HostCapability =
  | AssetsCapability
  | ClockCapability
  | DrawCapability
  | EngineFilesCapability
  | EnvCapability
  | FfmpegCapability
  | FsCapability
  | HostedFilesCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | PhononCapability
  | RepositoryModulesCapability
  | RunStorageCapability
  | SiteCapability
  | TexCapability;

/** The text of a module that gives the exports `names` of the provided package `name`. The entry
 * exports `provided`, so the videos and the commands have one engine. */
const providedModule = (name: string, names: readonly string[]): string =>
  [
    `import { provided } from ${JSON.stringify(import.meta.url)};`,
    `const from = provided[${JSON.stringify(name)}];`,
    ...names.map((one) => `export const ${one} = from.${one};`),
    "",
  ].join("\n");

/** A new name for a temporary file or folder. */
const randomName = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Rejects when `ended` resolves. */
async function stopped(ended: Promise<void>): Promise<never> {
  await ended;
  throw new Error("the command ended");
}

/** Runs `aula <args>` on `host`: the exit code. */
export async function run(args: readonly string[], host: Host, provided: Provided): Promise<number> {
  const { cwd, home, temp, terminal, variables } = host.env;
  using output = runLog(host.stdout, host.stderr, terminal);
  await using runStorage = memoryStorage();
  const fs = hostFs(host.fs, randomName);
  const http = hostHttp(host);
  const cache = assetCache(variables, home);
  /** The files of aula's packages, and their compiled modules. */
  const own: Pick<Assets, "packaged" | "wasm"> = {
    packaged: (url) => fs.readFile(new URL(url.href)),
    wasm: async (url) => WebAssembly.compile(await fs.readFile(new URL(url.href))),
  };
  const source = (url: string): string => {
    if (!url.startsWith(PROVIDED)) return fs.readFileSync(fileURLToPath(url), "utf8");
    const name = url.slice(PROVIDED.length);
    return providedModule(name, Object.keys(provided[name] ?? fault(`aula provides no ${name}`, "report it")));
  };
  const getNarratorsMemoized = (): Narrators =>
    once(capabilities, "narrators", () => keptNarrators(capabilities, cache, path.join(cache, "cues")));

  const capabilities: Capabilities<HostCapability> = Capabilities.create<HostCapability>({
    runStorage,
    fs,
    engineFiles: engineFiles(host.fs, randomName),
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
    phonon: async () => {
      const runtime = await import("phonon-tts/raw");
      // scripts/build-bare.ts puts the one-thread build here.
      await runtime.default({ module_or_path: await own.wasm(new URL("phonon_tts_simd_bg.wasm", import.meta.url)) });
      return runtime;
    },
    ffmpeg: host.ffmpeg,
    site: host.site,
    tex: importTex,
    repositoryModules: {
      folder: temp,
      provided: Object.fromEntries(Object.keys(provided).map((name) => [name, `${PROVIDED}${name}`])),
      load: (url) => host.importModule(url, source),
      esbuild: async () => {
        const wasmModule = await own.wasm(new URL("esbuild.wasm", import.meta.url));
        await esbuild.initialize({ wasmModule, worker: false });
        return esbuild;
      },
      typescript: async () => {
        const url = new URL("typescript.js", import.meta.url).href;
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- scripts/build-bare.ts writes the module
        return ((await host.importModule(url, source)) as { default: TypeScript }).default;
      },
      types: fileURLToPath(new URL("types/", import.meta.url)),
    },
    clock: {
      now: () => performance.now(),
      wall: () => Date.now(),
      after: (seconds, then) => {
        const timeout = setTimeout(then, seconds * 1000);
        return { [Symbol.dispose]: () => clearTimeout(timeout) };
      },
    },
    env: { variables, temp },
    narrator: {
      of: (voice, language) => getNarratorsMemoized().of(voice, language),
      files: (voice, language) => getNarratorsMemoized().files(voice, language),
    },
  });
  const start = async (command: CommandName, given: Args): Promise<number> => {
    // `install` puts the three aula packages at one version: it runs on any versions.
    if (command === "install") {
      const version = await cliVersion(capabilities);
      const { lines: done, failed } = host.install(repositoryOf(cwd, given), version, given.flags.has("--dry-run"));
      return printInstall(capabilities, {
        lines: [...done],
        failed: failed.map((one) => ({ severity: "error", stack: [], related: [], ...one })),
      });
    }
    return await startCommand(capabilities, cwd, command, given, {
      output,
      fetchLatest: (url, ended) => Promise.race([http(url), stopped(ended)]),
      run: () => runCommand(capabilities, cwd, command, given, lines),
    });
  };
  async function* lines(): AsyncGenerator<string> {
    for (let line = await host.readLine(); line != null; line = await host.readLine()) yield line;
  }
  return await withErrors(capabilities, cwd, () => runLine(capabilities, cwd, commandLine(args), start));
}

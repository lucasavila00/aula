// The commands of aula as one function (#2535): `run(args, host)` is `aula <args>`, with its output,
// its files and its exit code. It runs in a bare V8 context: scripts/build-bare.ts bundles it with no
// import of Node.
//
// It is an entry: it makes the bag of the run from what the host gives, and runs the
// same code (program.ts). `serve` is the entry of the other isolates of a run (chapter-isolates.ts).

import { fileURLToPath } from "node:url";

import { videoRun } from "@beff/aula";
import { Capabilities } from "@beff/diy";

import {
  type Assets,
  type AssetsCapability,
  type CommandName,
  fault,
  type HighlightCapability,
  memoryStorage,
  once,
  type PinnedFile,
  type RunStorage,
  type RunStorageCapability,
  type TexCapability,
  texClientOf,
} from "aula-engine";
import type { ClockCapability, HttpCapability, Log, LogCapability } from "aula-engine/capability";
import type { FsCapability, SiteCapability } from "aula-project/program";
import type { NarratorCapability, Narrators } from "aula-voice";

import { commandLine, type Args } from "../args.ts";
import { keptNarrators } from "../aula-voice.ts";
import type {
  CheckVersionCapability,
  DrawCapability,
  EnvCapability,
  FfmpegCapability,
  HostedCapability,
  IsolatesCapability,
  NativeVoiceCapability,
  RepositoryModulesCapability,
  StdinCapability,
  StoppingCapability,
  TypeCheckCapability,
} from "../capabilities.ts";
import { type ChapterAnswer, type ChapterCall, type ChapterStart, serveChapters } from "../chapter-isolates.ts";
import { getCloud } from "../cloud.ts";
import { printInstall, runCommand, runLine, startCommand, withErrors } from "../program.ts";
import { type ProgressReader, runLog, type RunLog } from "../run-log.ts";
import { repositoryOf } from "../run.ts";
import { hostHttp } from "./host-http.ts";
import { hostFs } from "./host-fs.ts";
import type { Host } from "./host.ts";

/** The bundler puts the module into the file of the program, and its code runs at the call: a formula is sync, so it cannot
 * await an `import()`. */
declare const require: (name: "aula-engine/mathjax") => typeof import("aula-engine/mathjax");

/** The part of the WebAssembly API that aula uses: the types of this package have none. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

/** The scheme of the modules of `@beff/aula` and `@beff/aula-method` for the videos. */
const PROVIDED = "aula-provided:";

/** The start of the URL of a module of the repository, before its path. */
const TREE = "tree:///";

/** The types of the packages that aula provides to the videos (scripts/build-bare.ts). */
const TYPES = fileURLToPath(new URL("types/node_modules", import.meta.url));

/** The packages that aula provides to the videos: the exports of each one, by its name. */
export type Provided = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** The capabilities of a run on a host. */
type HostCapability =
  | AssetsCapability
  | CheckVersionCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FfmpegCapability
  | FsCapability
  | HighlightCapability
  | HostedCapability
  | HttpCapability
  | IsolatesCapability
  | LogCapability
  | NarratorCapability
  | NativeVoiceCapability
  | RepositoryModulesCapability
  | RunStorageCapability
  | SiteCapability
  | StdinCapability
  | StoppingCapability
  | TexCapability
  | TypeCheckCapability;

/** The text of a module that gives the exports `names` of the provided package `name`. The entry
 * exports `provided`, so the videos and the commands have one engine. */
const providedModule = (name: string, names: readonly string[]): string =>
  [
    `import { provided } from ${JSON.stringify(import.meta.url)};`,
    `const from = provided[${JSON.stringify(name)}];`,
    ...names.map((one) => `export const ${one} = from.${one};`),
    "",
  ].join("\n");

/** A new name for a temporary folder. */
const randomName = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Who reads the progress of `aula <args>`. A server runs `narrate`, `mix` and `build --for-server`
 * (docs/contracts/build-play.md). */
function readerOf([command, ...given]: readonly string[], terminal: boolean): ProgressReader {
  const forServer = command === "build" && given.includes("--for-server");
  if (command === "narrate" || command === "mix" || forServer) return "server";
  return terminal ? "terminal" : "none";
}

/** The output of a run, for its reader. */
function outputOf({ stdout, stderr }: Host, reader: ProgressReader): RunLog {
  return runLog(stdout, stderr, reader, () => performance.now());
}

/** The bag of an isolate on `host`. */
function bagOf(host: Host, provided: Provided, log: Log, runStorage: RunStorage): Capabilities<HostCapability> {
  const { cloud, temp, version } = host.env;
  const fs = hostFs(host.fs, randomName);
  const http = hostHttp(host);
  /** The files of aula's packages, and their compiled modules. */
  const own: Pick<Assets, "wasm"> = {
    wasm: async ({ href }) => {
      const kept = host.wasm.get(href);
      if (kept != null) return kept;
      const made = await WebAssembly.compile(await fs.readFile(new URL(href)));
      host.wasm.keep(href, made);
      return made;
    },
  };
  /** The text of the module of a package that aula provides. */
  const source = (url: string): string => {
    const name = url.slice(PROVIDED.length);
    return providedModule(name, Object.keys(provided[name] ?? fault(`aula provides no ${name}`, "report it")));
  };
  const getNarratorsMemoized = (): Narrators => once(capabilities, "narrators", () => keptNarrators(capabilities));

  const capabilities: Capabilities<HostCapability> = Capabilities.create<HostCapability>({
    runStorage,
    fs,
    draw: host.draw,
    log,
    assets: {
      ...own,
      hosted: async ({ sha256 }: PinnedFile) => {
        const got = await host.hosted({ sha256, cloud: getCloud(capabilities) });
        if (got._tag === "Left") return { _tag: "Left", left: got.left.message };
        return { _tag: "Right", right: await fs.readFile(got.right) };
      },
    },
    nativeVoice: host.voice,
    hosted: host.hosted,
    checkVersion: host.checkVersion,
    http,
    ffmpeg: host.ffmpeg,
    highlight: host.highlight,
    site: host.site,
    stdin: host.stdin,
    stopping: host.stopping,
    tex: () => texClientOf(capabilities, require("aula-engine/mathjax").texClient()),
    repositoryModules: {
      open: (input) => host.modules.open({ ...input, provided: Object.keys(provided) }),
      load: (file) => host.importModule(`${TREE}${file}`, source),
      original: host.modules.original,
      graph: host.modules.graph,
    },
    typeCheck: {
      start: (input) => host.types.start({ ...input, types: TYPES, provided: Object.keys(provided) }),
      use: (videos) => host.types.use(videos),
      checked: async () => await host.types.checked(),
    },
    clock: {
      now: () => performance.now(),
      wall: () => Date.now(),
      after: (seconds, then) => {
        const timeout = setTimeout(then, seconds * 1000);
        return { [Symbol.dispose]: () => clearTimeout(timeout) };
      },
    },
    env: { version, temp, cloud },
    narrator: {
      of: (language) => getNarratorsMemoized().of(language),
      files: (language) => getNarratorsMemoized().files(language),
    },
    isolates: (start) => {
      const kept = host.isolates.add(start);
      return (call) => host.isolates.run(kept, call);
    },
  });
  return capabilities;
}

/** Does the steps of chapters in another isolate of a run, on its `host`: the function that does one. The bag stays
 * open until the end of the isolate. */
export async function serve(
  start: ChapterStart,
  host: Host,
  provided: Provided,
): Promise<(call: ChapterCall) => Promise<ChapterAnswer>> {
  const capabilities = bagOf(host, provided, outputOf(host, start.working ? "server" : "none").log, memoryStorage());
  await videoRun(capabilities);
  return await serveChapters(capabilities, start);
}

/** Runs `aula <args>` on `host`: the exit code. */
export async function run(args: readonly string[], host: Host, provided: Provided): Promise<number> {
  const { cwd } = host.env;
  using output = outputOf(host, readerOf(args, host.env.terminal));
  await using runStorage = memoryStorage();
  const capabilities = bagOf(host, provided, output.log, runStorage);
  const start = async (command: CommandName, given: Args): Promise<number> => {
    // `install` puts the three aula packages at one version: it runs on any versions.
    if (command === "install") {
      return printInstall(capabilities, host.install(repositoryOf(cwd, given), given.flags.has("--dry-run")));
    }
    return await startCommand(capabilities, cwd, command, given, (repositoryCommand) =>
      runCommand(capabilities, cwd, repositoryCommand, given),
    );
  };
  return await withErrors(capabilities, cwd, () => runLine(capabilities, cwd, commandLine(args), start));
}

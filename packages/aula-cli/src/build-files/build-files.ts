// The build of aula as a function (#2532): `build(files)` gives what `aula build <out>
// --json-metadata <file> --thumbnails <folder>` writes, from files in memory. It runs in one thread of
// a bare V8 context: scripts/build-files.ts bundles it with no import of Node.
//
// It is an entry, as cli.ts is: it makes the bag of the run and calls the same code (`runBuild`). Only
// the I/O is different:
// - the files are in memory (`memoryFs`), aula's own package and the CDN files too;
// - the bundler is the browser build of esbuild-wasm, in this thread;
// - the host imports the modules of a bundle, from the texts in memory (`BuildHost.importModule`);
// - a cue is timed in this thread, with no worker pool;
// - nothing downloads.
//
// The other commands get an entry here in the same way: `inRun` opens the run on the files, and the
// command is a function of the bag.

import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm/esm/browser.js";

import { videoRun } from "@beff/aula";
import type { BuildMetadata } from "aula-cloud-core";
import {
  type AssetsCapability,
  diagnosticsOf,
  fault,
  getEngineMemoized,
  importTex,
  memoryStorage,
  parseJson,
  type PinnedFile,
  type RunStorageCapability,
  settled,
  type TexCapability,
} from "aula-engine";
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { packagedFiles } from "aula-engine/node";
import { getDeclaredRepositoryMemoized, oneVersion } from "aula-project/node";
import { type NarratorCapability, type PhononCapability, voiceNarrator } from "aula-voice";
import { type FsCapability, placed } from "aula-voice/node";

import { runBuild } from "../build.ts";
import type { EnvCapability, HostedFilesCapability, RepositoryModulesCapability } from "../capabilities.ts";
import { cliVersion, PACKAGE } from "../package.ts";
import { host as fileHost } from "../video.ts";
import { memoryFs } from "./memory-fs.ts";

/** The folder of the CDN files in `files`: the file with the key `<key>` is `/aula-cdn/<key>`. */
const CDN = "/aula-cdn";
/** The folder of the files that a run writes. */
const WORK = "/aula-work";
/** The scheme of the modules of `@beff/aula` and `@beff/aula-method` for the videos. */
const PROVIDED = "aula-provided:";

/** What the host of the build gives. */
export interface BuildHost {
  /** The folder of the repository in `files`: the folder of its `aula.json`. */
  readonly repository: string;
  /** Imports the ES module at `url` and gives its exports. `source` gives the text of the module at a
   * URL. The host resolves an `import` or `import()` of a module against the URL of that module, asks
   * `source` for each module one time, and gives the module of this build for its own URL. */
  readonly importModule: (url: string, source: (url: string) => string) => Promise<unknown>;
}

/** What a build makes. */
export interface BuildOutput {
  /** The files of the site, by their paths from its root. Empty when the check found errors. */
  site: Map<string, Uint8Array>;
  metadata: BuildMetadata;
  /** The PNG of each video, by its `thumbnail` in the metadata. Empty when the check found errors. */
  thumbnails: Map<string, Uint8Array>;
}

/** The packages that aula provides to the videos: the exports of each one, by its name. */
export type Provided = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** The capabilities of a run on files in memory. */
type FilesCapability =
  | AssetsCapability
  | ClockCapability
  | EnvCapability
  | FsCapability
  | HostedFilesCapability
  | LogCapability
  | NarratorCapability
  | PhononCapability
  | RepositoryModulesCapability
  | RunStorageCapability
  | TexCapability;

/** The text of a module that gives the exports `names` of the provided package `name`. The entry
 * exports `provided`, so the videos and the build have one engine. */
const providedModule = (name: string, names: readonly string[]): string =>
  [
    `import { provided } from ${JSON.stringify(import.meta.url)};`,
    `const from = provided[${JSON.stringify(name)}];`,
    ...names.map((one) => `export const ${one} = from.${one};`),
    "",
  ].join("\n");

/** Runs `task` with the bag of a run on `files`, and closes the run. An error of the run has the text
 * that the CLI prints for it. */
async function inRun<T>(
  files: ReadonlyMap<string, Uint8Array>,
  host: BuildHost,
  provided: Provided,
  task: (
    capabilities: Capabilities<FilesCapability>,
    filesIn: (folder: string) => Map<string, Uint8Array>,
  ) => Promise<T>,
): Promise<T> {
  await using runStorage = memoryStorage();
  const { fs, filesIn } = memoryFs(files);
  await fs.mkdir(WORK);
  const own = packagedFiles((url) => fs.readFile(url));
  const source = (url: string): string => {
    if (!url.startsWith(PROVIDED)) return fs.readFileSync(fileURLToPath(url), "utf8");
    const name = url.slice(PROVIDED.length);
    return providedModule(name, Object.keys(provided[name] ?? fault(`aula provides no ${name}`, "report it")));
  };
  const capabilities: Capabilities<FilesCapability> = Capabilities.create<FilesCapability>({
    runStorage,
    fs,
    log: {
      out: (line) => console.log(line),
      write: (text) => console.log(text.trimEnd()),
      err: (line) => console.error(line),
    },
    assets: {
      ...own,
      hosted: async (file: PinnedFile) => {
        const [at] = await placed(capabilities, [file], null);
        const key = `${CDN}/${at?.key ?? fault(`no place of ${file.name}`, "report it")}`;
        const bytes = files.get(key);
        return bytes == null ? { _tag: "Left", left: `the build has no file ${key}` } : { _tag: "Right", right: bytes };
      },
    },
    tex: { async: importTex },
    repositoryModules: {
      folder: WORK,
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
      timeout: () => fault("the build has no network", "report it"),
      // No worker waits for this thread.
      pause: () => Promise.resolve(),
      after: () => fault("the build has no worker pool", "report it"),
    },
    env: { variables: {}, temp: WORK, cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
    narrator: {
      of: (voice, language) => ({
        ...voiceNarrator(capabilities, voice, language),
        // The predicted clock is aula-voice's, whatever the voice (`pooledNarrators`).
        predict: async (words, text) => {
          const { site } = await getEngineMemoized(capabilities);
          return voiceNarrator(capabilities, site.defaultVoice(language), language).predict(words, text);
        },
      }),
      files: () => Promise.resolve({ _tag: "Right", right: undefined }),
    },
    phonon: () => fault("the build makes no speech", "report it"),
    hostedFiles: () => fault("the build copies no CDN file", "report it"),
  });
  await using _aulaRun = await videoRun(capabilities);
  try {
    return await task(capabilities, filesIn);
  } catch (error) {
    const { engine } = await getEngineMemoized(capabilities);
    const text = engine.renderDiagnostics(diagnosticsOf(capabilities, error, fileHost(capabilities, host.repository)));
    throw new Error(text.trimEnd(), { cause: error });
  }
}

/** The CDN files that `build` reads, for the language of the repository: the host puts each one in
 * `files`, at `/aula-cdn/<key>`, after a check of its SHA-256. None when `aula.json` does not load: the
 * build gives that error. */
export function cdnFiles(
  files: ReadonlyMap<string, Uint8Array>,
  host: BuildHost,
  provided: Provided,
): Promise<{ key: string; sha256: string; bytes: number }[]> {
  return inRun(files, host, provided, async (capabilities) => {
    const { repository } = host;
    const declared = await settled(getDeclaredRepositoryMemoized(capabilities, repository, repository));
    if (declared._tag === "Left" || declared.right == null) return [];
    const { language } = declared.right;
    const { site } = await getEngineMemoized(capabilities);
    const tagger = site.catalog().taggers.find((one) => one.language === language);
    const pinned = [...site.voiceFiles(site.defaultVoice(language), language).files, ...(tagger?.files ?? [])];
    return (await placed(capabilities, pinned, null)).map(({ key, sha256, bytes }) => ({ key, sha256, bytes }));
  });
}

/** Builds the repository `host.repository` of `files`: the bytes of each file, by its absolute path.
 * `files` has the repository, its `node_modules` with no links, this package at the path of
 * `import.meta.url`, and the CDN files (`cdnFiles`). It rejects where `aula build` exits with an error. */
export function build(
  files: ReadonlyMap<string, Uint8Array>,
  host: BuildHost,
  provided: Provided,
): Promise<BuildOutput> {
  return inRun(files, host, provided, async (capabilities, filesIn) => {
    const { repository } = host;
    await oneVersion(capabilities, repository, await cliVersion(capabilities, PACKAGE));
    const out = `${WORK}/site`;
    const thumbnails = `${WORK}/thumbnails`;
    const jsonMetadata = `${WORK}/aula-build.json`;
    await runBuild(capabilities, repository, { folder: repository, out, base: null, jsonMetadata, thumbnails });
    const json = parseJson(await capabilities.fs.readFile(jsonMetadata, "utf8"));
    if (json._tag === "Left") throw json.left;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `runBuild` wrote it in this run
    const metadata = json.right as BuildMetadata;
    if (metadata.result === "failed") return { site: new Map(), metadata, thumbnails: new Map() };
    const videos = metadata.videos.map((video) => ({ ...video, thumbnail: `${video.id}.png` }));
    return { site: filesIn(out), metadata: { ...metadata, videos }, thumbnails: filesIn(thumbnails) };
  });
}

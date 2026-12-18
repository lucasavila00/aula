// Load the videos of a root the way the page does: from the canonical `WorkspaceBundle` of the
// synthetic entry that its `aula.json` declares, split at each `import()` (ADR 16). Node is the
// compiler frontend: it bundles the root with esbuild, writes the files to a scratch folder and
// imports them. Every command loads the root through `withRoot`, which keeps the one bundle and
// its scratch files for the run in `runStorage`.
//
// The host reads the files of the root for `exists` and `media`, and names each file of the
// bundle from the working directory, as Node's own host did; its stack frames map back to the
// files of the tree through the source map of the bundle. One resolver turns a root folder into
// the list of videos; the engine's `run-videos` filters drafts.

import type { LogCapability } from "aula-engine/capability";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";
import type { LazyVideo, NarrationLanguage, VideoInputs } from "@beff/aula";

import {
  bundleWorkspace,
  type ImportMap,
  partFindings,
  declaredEntryTree,
  noAulaJson,
  ROOT_ENTRY,
  SOURCE_PREFIX,
  type WorkspaceBundle,
  type DeclaredModules,
  loadBuiltVideos,
  type LoadedWorkspace,
  type LoadFile,
  loadProject,
  type LocalVideo,
} from "aula-project";
import { type DeclaredRoot, declaredRoot, host as nodeHost, writtenBundle } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import { bundleFrames, getSourceMapsMemoized } from "aula-video";
import {
  type Diagnostic,
  type Either,
  fault,
  Lazy,
  Problems,
  type Host,
  type MediaSource,
  type TexCapability,
  planned,
  settled,
  once,
  type AssetsCapability,
  type RunStorageCapability,
  getEngineMemoized,
} from "aula-engine";

import { recommendedVoice, videoRun } from "@beff/aula";

import { getBundlerMemoized, nodeTree, type NodeTree } from "./bundler.ts";

import { tempFolder } from "./temp.ts";

/** What the videos of a root load as: the options of a run that change the resolved videos. */
export interface RootLoadOptions {
  /** Keep the `ruleSet` of each theme (`aula check`, `preview`, `export`, `timeline`); false for
   * `aula site` and `aula web`, which check nothing. */
  rules: boolean;
  /** The voice of the run, as `resolveVideos` takes it (`--voice`, or the recommended voice). */
  voice: VideoInputs["voice"];
  /** The notice of the run (`--notice`), or undefined. */
  notice?: VideoInputs["notice"] | null | undefined;
  /** How a missing `aula.json` names the folder; the root folder itself when not given. */
  folderLabel?: string | null | undefined;
}

/** What picks one video of a root: the engine's `run-videos` only. */
export interface VideoPickOptions {
  command: string;
  only?: string | null | undefined;
  includeDrafts: boolean;
  one: boolean;
}

/** The videos of a root as `aula site`, `aula web`, and every command load them: the bundle of
 * its entry module, the bundle's files written to a scratch folder and imported. */
export interface BuiltRoot {
  /** The working directory: the host names files from it. */
  root: string;
  /** The folder of the tree of the bundle. */
  treeRoot: string;
  declared: DeclaredRoot;
  bundle: WorkspaceBundle;
  inputs: string[];
  workspace: LoadedWorkspace;
  /** The ids of the listed videos, in order. */
  ids: readonly string[];
  /** The listed video `id` with its chapters (`loadProject`): a keyed lazy (ADR 17), so a video's
   * chapters load once, and only when a step needs them. Left with its diagnostics when it does not
   * load. Throws the errors of its chapter modules. */
  project(id: string): Promise<Either<Diagnostic[], LocalVideo>>;
  host: Host;
}

/** A bundle of one root, written to its scratch folder: the files stay until the run ends or the
 * root changes (`invalidateRoot`), so the lazy thunks of its videos still import them. */
interface PreparedRoot {
  key: string;
  bundle: WorkspaceBundle;
  inputs: string[];
  load: LoadFile;
  close(): Promise<void>;
}

interface CacheEntry {
  folder: string;
  promise: Promise<Either<Diagnostic[], PreparedRoot>>;
}

/** The bundles of the roots of one run, kept in `runStorage`. */
class RootCache implements AsyncDisposable {
  readonly entries = new Map<string, CacheEntry>();

  async [Symbol.asyncDispose](): Promise<void> {
    const entries = [...this.entries.values()];
    this.entries.clear();
    for (const entry of entries) {
      const result = await settled(entry.promise);
      if (result._tag === "Right" && result.right._tag === "Right") await result.right.right.close();
    }
  }
}

/** The caches of every capability bag of the run: each bag sees one cache, and the run closes
 * all of them when it ends. */
class RootCaches implements AsyncDisposable {
  readonly all: RootCache[] = [];

  async [Symbol.asyncDispose](): Promise<void> {
    for (const cache of this.all.toReversed()) await cache[Symbol.asyncDispose]();
  }
}

const cachesByBag = new WeakMap<object, RootCache>();

function rootCache(capabilities: Capabilities<RunStorageCapability>): RootCache {
  // diy-ignore-next-line -- the identity of the bag keeps the cache of each bag apart; once reads runStorage
  const known = cachesByBag.get(capabilities);
  if (known != null) return known;
  const set = once(capabilities, "root-caches", () => new RootCaches());
  const made = new RootCache();
  set.all.push(made);
  // diy-ignore-next-line -- the identity of the bag keeps the cache of each bag apart; once reads runStorage
  cachesByBag.set(capabilities, made);
  return made;
}

/** Drops the bundle of `folder` from the run and removes its scratch folder: `aula web` calls it
 * after a file changed, so the next load bundles the files again. */
export async function invalidateRoot(capabilities: Capabilities<RunStorageCapability>, folder: string): Promise<void> {
  const cache = rootCache(capabilities);
  const at = path.resolve(folder);
  const removed: CacheEntry[] = [];
  for (const [key, entry] of cache.entries) {
    if (entry.folder !== at) continue;
    cache.entries.delete(key);
    removed.push(entry);
  }
  for (const entry of removed) {
    const result = await settled(entry.promise);
    if (result._tag === "Right" && result.right._tag === "Right") await result.right.right.close();
  }
}

const player = (): ImportMap => {
  // Prefer the CLI's bundled public entries (published CLI has no `@beff/aula` dependency);
  // fall back to the workspace packages when running from sources.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const built = existsSync(path.join(here, "aula.js"));
  const aula = built ? pathToFileURL(path.join(here, "aula.js")).href : import.meta.resolve("@beff/aula");
  const method = built
    ? pathToFileURL(path.join(here, "aula-method.js")).href
    : new URL("../../aula-method/src/index.ts", import.meta.url).href;
  return { "@beff/aula": aula, "@beff/aula-method": method };
};

const missingPackageMessage = (specifier: string): string =>
  `cannot find the package "${specifier}" in node_modules or the workspace packages`;

/** Builds and writes the bundle of the root `folder` for the scratch folder of a prepared root. */
async function prepareRoot(
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  folder: string,
  tree: NodeTree,
  modules: DeclaredModules,
  key: string,
): Promise<Either<Diagnostic[], PreparedRoot>> {
  const bundled = await bundleWorkspace(
    getBundlerMemoized(capabilities),
    declaredEntryTree(tree, modules),
    path.basename(folder),
    ROOT_ENTRY,
  );
  if (bundled._tag === "Left") return bundled;
  const { bundle, inputs } = bundled.right;
  const scratch = await tempFolder(capabilities, path.join(os.tmpdir(), "aula-workspace-"));
  const scratchPath = scratch.path;
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await scratch[Symbol.asyncDispose]();
  };
  const written = await settled(
    writtenBundle(
      capabilities,
      path.join(scratchPath, "bundle"),
      bundle.files,
      player(),
      (url) => import(url),
      (at, map) => {
        getSourceMapsMemoized(capabilities).add(pathToFileURL(at).href, map, SOURCE_PREFIX);
        getSourceMapsMemoized(capabilities).add(at, map, SOURCE_PREFIX);
      },
    ),
  );
  if (written._tag === "Left") {
    await close();
    throw written.left;
  }
  return {
    _tag: "Right",
    right: { key, bundle, inputs, load: written.right, close },
  };
}

/** The bundle of the root of `folder`: one time in the run for its declared modules, with its
 * files written to a scratch folder and mapped back through their source maps. */
async function getPreparedRoot(
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  folder: string,
  tree: NodeTree,
  treeRoot: string,
  modules: DeclaredModules,
): Promise<{ key: string; result: Either<Diagnostic[], PreparedRoot> }> {
  const key = `${path.resolve(folder)}|${path.resolve(treeRoot)}|${JSON.stringify(modules)}`;
  const cache = rootCache(capabilities);
  const existing = cache.entries.get(key);
  if (existing != null) return { key, result: await existing.promise };
  const promise = prepareRoot(capabilities, folder, tree, modules, key);
  cache.entries.set(key, { folder: path.resolve(folder), promise });
  return { key, result: await promise };
}

/** Runs `use` on the root `folder` (absolute), with its files named from `root` (the working
 * directory), its listed videos and their host. Gives Left with `no-aula-json` when the root has
 * no `aula.json`, `bad-entry` naming its `aula.json` when a declared entry or theme module does
 * not exist, and the errors of the bundle. The bundle is built one time in the run. */
export async function withRoot<T>(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  root: string,
  folder: string,
  includeDrafts: boolean,
  options: RootLoadOptions,
  use: (built: BuiltRoot) => Promise<Either<Diagnostic[], T>>,
): Promise<Either<Diagnostic[], T>> {
  const declared = await declaredRoot(capabilities, root, folder);
  if (declared == null) {
    const label = options.folderLabel ?? (path.relative(root, folder) || ".");
    return { _tag: "Left", left: [noAulaJson(label)] };
  }
  const engine = await getEngineMemoized(capabilities);
  const named = (at: string): string => path.relative(root, at) || at;
  const missing = (kind: "entry" | "theme"): Problems => {
    const written = kind === "entry" ? declared.entryWritten : declared.themeWritten;
    const module = kind === "entry" ? declared.entry : declared.theme;
    const shownModule =
      kind === "theme" && declared.themeSpecifier != null ? undefined : module == null ? undefined : named(module);
    return new Problems([engine.site.missingModule(named(declared.file), kind, written, shownModule)]);
  };
  if (!capabilities.fs.existsSync(declared.entry)) return { _tag: "Left", left: missing("entry").diagnostics };
  if (declared.theme != null && !capabilities.fs.existsSync(declared.theme)) {
    return { _tag: "Left", left: missing("theme").diagnostics };
  }
  const resolvedRoot = path.resolve(root);
  const resolvedFolder = path.resolve(folder);
  const inside = path.relative(resolvedRoot, resolvedFolder);
  const treeRoot =
    inside === "" || (!inside.startsWith("..") && !path.isAbsolute(inside)) ? resolvedRoot : resolvedFolder;
  const tree = nodeTree(capabilities, treeRoot);
  const rel = (at: string): string => path.relative(treeRoot, at).split(path.sep).join("/");
  const modules: DeclaredModules = {
    file: rel(declared.file),
    entryWritten: declared.entryWritten,
    themeWritten: declared.themeWritten,
    entryPath: rel(declared.entry),
    themePath: declared.themeSpecifier ?? (declared.theme != null ? rel(declared.theme) : declared.themeWritten),
    themeIsPackage: declared.themeSpecifier != null,
    language: declared.language,
    warningsAreErrors: declared.warningsAreErrors,
  };
  const preparedRoot = await getPreparedRoot(capabilities, folder, tree, treeRoot, modules);
  const frames = await bundleFrames(capabilities, getSourceMapsMemoized(capabilities).original);
  const node = nodeHost(capabilities, engine, root, [fileURLToPath(import.meta.url)]);
  const namedTree = (file: string): string | null | undefined => {
    if (file === "" || /^[a-z][a-z0-9+.-]*:/i.test(file)) return undefined;
    return node.name(tree.diskPath(file));
  };
  const shown = (left: readonly Diagnostic[]): Diagnostic[] =>
    left.map((d) =>
      d.location == null
        ? d
        : { ...d, location: { ...d.location, file: namedTree(d.location.file) ?? d.location.file } },
    );
  if (preparedRoot.result._tag === "Left") {
    const left = preparedRoot.result.left;
    const theme = declared.themeSpecifier;
    if (
      theme != null &&
      left.some(
        (diagnostic) =>
          diagnostic.message === missingPackageMessage(theme) ||
          (diagnostic.location?.file === ROOT_ENTRY && diagnostic.location.line === 1),
      )
    ) {
      return { _tag: "Left", left: missing("theme").diagnostics };
    }
    return { _tag: "Left", left: shown(left) };
  }
  const prepared = preparedRoot.result.right;
  const bundle = includeDrafts ? { ...prepared.bundle, includeDrafts: true } : prepared.bundle;
  const exists = (file: string): boolean => capabilities.fs.existsSync(path.resolve(folder, file));
  const media = (file: string): MediaSource | null | undefined => {
    const first = file.startsWith("node_modules/") ? tree.diskPath(file) : path.resolve(root, file);
    const second = tree.diskPath(file);
    for (const at of first === second ? [first] : [first, second]) {
      const stat = capabilities.fs.statSync(at, { throwIfNoEntry: false });
      if (stat?.isFile() === true) {
        return {
          size: stat.size,
          read: () => new Uint8Array(capabilities.fs.readFileSync(at)),
        };
      }
    }
    return undefined;
  };
  const host: Host = { frames, name: namedTree, exists, media };
  const loaded = await loadBuiltVideos(
    capabilities,
    bundle,
    host,
    prepared.load,
    options.voice,
    options.notice,
    options.rules,
  );
  if (loaded._tag === "Left") {
    rootCache(capabilities).entries.delete(preparedRoot.key);
    await prepared.close();
    return loaded;
  }
  await using lazies = Lazy.scope();
  const listed = planned(engine, () =>
    engine.engine.runVideos(
      {
        command: "site",
        entry: bundle.name,
        series: loaded.right.root !== "video",
        includeDrafts,
        one: false,
      },
      loaded.right.videos.map((video) => ({ id: video.id, draft: video.draft ?? false })),
    ),
  )
    .filter((video) => video.skip == null)
    .map(({ id }) => loaded.right.videos.find((video) => video.id === id) ?? fault(`no listed video ${id}`));
  const project = lazies.keyed(async (id: string): Promise<Either<Diagnostic[], LocalVideo>> => {
    const opened = await loadProject(
      engine,
      listed.find((video) => video.id === id) ?? fault(`no listed video ${id}`),
      host,
    );
    return opened;
  });
  return await use({
    root,
    treeRoot,
    declared,
    bundle,
    inputs: prepared.inputs,
    workspace: loaded.right,
    ids: listed.map((video) => video.id),
    project,
    host,
  });
}

/** The one video of a command, from the workspace of an open root: the video of the root or
 * `--video` of its series, picked by the engine's `run-videos` only. Its chapters are not loaded. */
export async function selectVideo(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  built: Pick<BuiltRoot, "root" | "declared" | "workspace">,
  pick: VideoPickOptions,
): Promise<LazyVideo> {
  const engine = await getEngineMemoized(capabilities);
  const videos = built.workspace.videos.map(({ id, draft }) => ({ id, draft: draft ?? false }));
  const [picked] = planned(engine, () =>
    engine.engine.runVideos(
      {
        command: pick.command,
        entry: path.relative(built.root, built.declared.entry),
        series: built.workspace.root !== "video",
        ...(pick.only == null ? {} : { only: pick.only }),
        includeDrafts: pick.includeDrafts,
        one: pick.one,
      },
      videos,
    ),
  );
  const found = built.workspace.videos.find((video) => video.id === picked?.id);
  if (found == null) throw new Error(`aula ${pick.command}: the engine picked no video`);
  return found;
}

/** The one video of a command of `folder`, loaded through `withRoot` and picked by the engine's
 * `run-videos` only (`selectVideo`). Throws Problems when the root or the pick fails. */
export async function pickVideo(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  root: string,
  folder: string,
  options: RootLoadOptions & VideoPickOptions,
): Promise<LazyVideo> {
  const found = await withRoot(
    capabilities,
    root,
    folder,
    options.includeDrafts,
    {
      rules: options.rules,
      voice: options.voice,
      notice: options.notice,
      folderLabel: options.folderLabel,
    },
    async (built): Promise<Either<Diagnostic[], LazyVideo>> => ({
      _tag: "Right",
      right: await selectVideo(capabilities, built, options),
    }),
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

/** The findings of the lazy parts of the listed videos `ids` of an open root, by id (ADR 16):
 * the `chapter-static-import` errors of the bundle (`partFindings`), the error of a thumbnail
 * module that does not load, and with `thumbnails` the errors of each thumbnail, drawn here
 * (`aula check`, ADR 10). It loads the chapters of `ids` only. */
export async function rootPartFindingsOf(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | TexCapability>,
  built: BuiltRoot,
  ids: readonly string[],
  thumbnails: boolean,
): Promise<Map<string, Diagnostic[]>> {
  const projects = await Promise.all(
    ids
      .filter((id) => built.ids.includes(id))
      .map(async (id) => {
        const project = await built.project(id);
        if (project._tag === "Left") throw new Problems(project.left);
        return project.right;
      }),
  );
  const relativeTo =
    (base: string) =>
    (left: readonly Diagnostic[]): Diagnostic[] =>
      left.map((d) => {
        if (d.location == null) return d;
        const at = path.resolve(base, d.location.file);
        return {
          ...d,
          location: { ...d.location, file: path.relative(built.declared.folder, at).split(path.sep).join("/") },
        };
      });
  const fromTree = relativeTo(built.treeRoot);
  const fromHost = relativeTo(built.root);
  const partFindingsOf = await partFindings(capabilities, built.bundle, projects);
  const drawn = await Promise.all(
    projects.map(async (project): Promise<[string, Diagnostic[]]> => {
      await using run = await videoRun(capabilities);
      const parts = fromTree(partFindingsOf.get(project.id) ?? []);
      const module = await project.thumbnailModule();
      if (module._tag === "Left") return [project.id, [...fromHost(module.left), ...parts]];
      if (!thumbnails) return [project.id, parts];
      const scene = project.thumbnail(module.right);
      return [project.id, [...(scene._tag === "Left" ? fromHost(scene.left) : []), ...parts]];
    }),
  );
  return new Map(drawn);
}

/** The findings of the lazy parts of the listed videos `ids` of `root`, by id (ADR 16):
 * `rootPartFindingsOf` on the bundle of `root`. It loads the chapters of `ids` only. */
export async function rootPartFindings(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  root: string,
  includeDrafts: boolean,
  ids: readonly string[],
  thumbnails: boolean,
): Promise<Map<string, Diagnostic[]>> {
  const found = await withRoot(
    capabilities,
    root,
    root,
    includeDrafts,
    { rules: false, voice: recommendedVoice, notice: undefined, folderLabel: root },
    async (built): Promise<Either<Diagnostic[], Map<string, Diagnostic[]>>> => ({
      _tag: "Right",
      right: await rootPartFindingsOf(capabilities, built, ids, thumbnails),
    }),
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

/** The videos of a root and what it gives the site, after `resolveRootProjects`. */
interface ResolvedRoot {
  root: LoadedWorkspace["root"];
  /** The `language` of the root's `aula.json`. */
  language: NarrationLanguage;
  title: string;
  description: LoadedWorkspace["description"];
  series: LoadedWorkspace["series"];
  projects: LocalVideo[];
  bundle: WorkspaceBundle;
  inputs: string[];
  /** `bundle.voices` of the root's aula.json: `"all"`, or the voices that `--copy-assets`
   * bundles besides the aula voice. */
  bundled: "all" | readonly string[];
}

/** The videos of the entry module of `root` after draft filtering, with their chapters: one shared
 * path for web and site. Prints a skip line for each draft left out. Left with the diagnostics of
 * a root that does not load, and the `chapter-static-import` errors (ADR 16). An empty `projects`
 * with skip lines means every video was a draft. The bundle keeps the drafts, and the page leaves
 * them out unless `includeDrafts`. */
export async function resolveRootProjects(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability | TexCapability>,
  root: string,
  includeDrafts: boolean,
): Promise<Either<Diagnostic[], ResolvedRoot>> {
  // The site lists each video with the first paragraph of its first chapter, so it loads the
  // chapters of each listed video. It draws no thumbnail: the page draws them. A chapter that loads
  // with the entry stops the site (ADR 16). `site` and `web` check nothing: the ruleSet is empty.
  const resolved = await withRoot(
    capabilities,
    root,
    root,
    includeDrafts,
    { rules: false, voice: recommendedVoice, notice: undefined, folderLabel: root },
    async (built): Promise<Either<Diagnostic[], BuiltRoot & { projects: LocalVideo[] }>> => {
      const loaded = await Promise.all(built.ids.map((id) => built.project(id)));
      const failed = loaded.flatMap((project) => (project._tag === "Left" ? project.left : []));
      if (failed.length > 0) return { _tag: "Left", left: failed };
      const projects = loaded.flatMap((project) => (project._tag === "Right" ? [project.right] : []));
      const problems = [...(await partFindings(capabilities, built.bundle, projects)).values()].flat();
      if (problems.length > 0) return { _tag: "Left", left: problems };
      return { _tag: "Right", right: { ...built, projects } };
    },
  );
  if (resolved._tag === "Left") return resolved;
  const { declared, bundle, inputs, workspace, projects } = resolved.right;
  const engine = await getEngineMemoized(capabilities);
  const run = { command: "site", entry: root, series: workspace.root !== "video", includeDrafts, one: false };
  const videos = workspace.videos.map((video) => ({ id: video.id, draft: video.draft ?? false }));
  for (const { skip } of planned(engine, () => engine.engine.runVideos(run, videos)))
    if (skip != null) capabilities.log.out(skip);
  // The voices that `--copy-assets` bundles besides the aula voice (#1560): `bundle.voices` of the
  // root's aula.json.
  const bundledVoices = declared.bundle?.voices ?? [];
  const { root: kind, title, description, series } = workspace;
  return {
    _tag: "Right",
    right: {
      root: kind,
      language: declared.language,
      title,
      description,
      series,
      projects,
      bundle,
      inputs,
      bundled: bundledVoices,
    },
  };
}

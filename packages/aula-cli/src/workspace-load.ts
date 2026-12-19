// Load the videos of a repository the way the page does: from the canonical `WorkspaceBundle` of the
// synthetic entry that its `aula.json` declares, split at each `import()` (ADR 16). Node is the
// compiler frontend: it bundles the repository with esbuild, writes the files to a scratch folder and
// imports them. Every command loads the repository through `withRepository`, which keeps the one bundle and
// its scratch files for the run in `runStorage`.
//
// The host reads the files of the repository for `exists` and `media`, and names each file of the
// bundle from the working directory, as Node's own host did; its stack frames map back to the
// files of the tree through the source map of the bundle. One resolver turns a repository folder into
// the list of videos; the engine's `run-videos` filters drafts.

import type { LogCapability } from "aula-engine/capability";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";
import type { LazyVideo, NarrationLanguage } from "@beff/aula";

import {
  bundleWorkspace,
  type ImportMap,
  partFindings,
  declaredEntryTree,
  noAulaJson,
  REPOSITORY_ENTRY,
  SOURCE_PREFIX,
  type WorkspaceBundle,
  type DeclaredModules,
  loadBuiltVideos,
  type LoadedWorkspace,
  type LoadFile,
  loadProject,
  type LocalVideo,
} from "aula-project";
import { type DeclaredRepository, declaredRepository, host as nodeHost, writtenBundle } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import { bundleFrames, getSourceMapsMemoized } from "aula-video";
import {
  type Diagnostic,
  type Either,
  fault,
  getEngineMemoized,
  Lazy,
  Problems,
  type Host,
  type MediaSource,
  planned,
  settled,
  once,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";

import { getBundlerMemoized, nodeTree, type NodeTree } from "./bundler.ts";

import { tempFolder } from "./temp.ts";

/** What the videos of a repository load as: the options of a run that change the resolved videos. */
export interface RepositoryLoadOptions {
  /** Keep the `rules` of each theme (`aula check`, `preview`, `export`, `timeline`); false for
   * `aula site` and `aula web`, which check nothing. */
  rules: boolean;
  /** How a missing `aula.json` names the folder; the repository folder itself when not given. */
  folderLabel?: string | null | undefined;
}

/** What picks one video of a repository: the engine's `run-videos` only. */
export interface VideoPickOptions {
  command: string;
  only?: string | null | undefined;
  includeDrafts: boolean;
  one: boolean;
}

/** The videos of a repository as `aula site`, `aula web`, and every command load them: the bundle of
 * its entry module, the bundle's files written to a scratch folder and imported. */
export interface BuiltRepository {
  /** The working directory: the host names files from it. */
  repository: string;
  /** The folder of the tree of the bundle. */
  treeRoot: string;
  declared: DeclaredRepository;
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

/** A bundle of one repository, written to its scratch folder: the files stay until the run ends or the
 * repository changes (`invalidateRepository`), so the lazy thunks of its videos still import them. */
interface PreparedRepository {
  key: string;
  bundle: WorkspaceBundle;
  inputs: string[];
  load: LoadFile;
  close(): Promise<void>;
}

interface CacheEntry {
  folder: string;
  promise: Promise<Either<Diagnostic[], PreparedRepository>>;
}

/** The bundles of the repositories of one run, kept in `runStorage`. */
class RepositoryCache implements AsyncDisposable {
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
class RepositoryCaches implements AsyncDisposable {
  readonly all: RepositoryCache[] = [];

  async [Symbol.asyncDispose](): Promise<void> {
    for (const cache of this.all.toReversed()) await cache[Symbol.asyncDispose]();
  }
}

const cachesByBag = new WeakMap<object, RepositoryCache>();

function repositoryCache(capabilities: Capabilities<RunStorageCapability>): RepositoryCache {
  // diy-ignore-next-line -- the identity of the bag keeps the cache of each bag apart; once reads runStorage
  const known = cachesByBag.get(capabilities);
  if (known != null) return known;
  const set = once(capabilities, "repository-caches", () => new RepositoryCaches());
  const made = new RepositoryCache();
  set.all.push(made);
  // diy-ignore-next-line -- the identity of the bag keeps the cache of each bag apart; once reads runStorage
  cachesByBag.set(capabilities, made);
  return made;
}

/** Drops the bundle of `folder` from the run and removes its scratch folder: `aula web` calls it
 * after a file changed, so the next load bundles the files again. */
export async function invalidateRepository(
  capabilities: Capabilities<RunStorageCapability>,
  folder: string,
): Promise<void> {
  const cache = repositoryCache(capabilities);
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

/** Builds and writes the bundle of the repository `folder` for the scratch folder of a prepared repository. */
async function prepareRepository(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  folder: string,
  tree: NodeTree,
  modules: DeclaredModules,
  key: string,
): Promise<Either<Diagnostic[], PreparedRepository>> {
  const bundled = await bundleWorkspace(
    getBundlerMemoized(capabilities),
    declaredEntryTree(tree, modules),
    path.basename(folder),
    REPOSITORY_ENTRY,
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

/** The bundle of the repository of `folder`: one time in the run for its declared modules, with its
 * files written to a scratch folder and mapped back through their source maps. */
async function getPreparedRepository(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  folder: string,
  tree: NodeTree,
  treeRoot: string,
  modules: DeclaredModules,
): Promise<{ key: string; result: Either<Diagnostic[], PreparedRepository> }> {
  const key = `${path.resolve(folder)}|${path.resolve(treeRoot)}|${JSON.stringify(modules)}`;
  const cache = repositoryCache(capabilities);
  const existing = cache.entries.get(key);
  if (existing != null) return { key, result: await existing.promise };
  const promise = prepareRepository(capabilities, folder, tree, modules, key);
  cache.entries.set(key, { folder: path.resolve(folder), promise });
  return { key, result: await promise };
}

/** Runs `use` on the repository `folder` (absolute), with its files named from `repository` (the working
 * directory), its listed videos and their host. Gives Left with `no-aula-json` when the repository has
 * no `aula.json`, `bad-entry` naming its `aula.json` when a declared entry or theme module does
 * not exist, and the errors of the bundle. The bundle is built one time in the run. */
export async function withRepository<T>(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
  includeDrafts: boolean,
  options: RepositoryLoadOptions,
  use: (built: BuiltRepository) => Promise<Either<Diagnostic[], T>>,
): Promise<Either<Diagnostic[], T>> {
  const declared = await declaredRepository(capabilities, repository, folder);
  if (declared == null) {
    const label = options.folderLabel ?? (path.relative(repository, folder) || ".");
    return { _tag: "Left", left: [noAulaJson(label)] };
  }
  const engine = await getEngineMemoized(capabilities);
  const named = (at: string): string => path.relative(repository, at) || at;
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
  const resolvedRepository = path.resolve(repository);
  const resolvedFolder = path.resolve(folder);
  const inside = path.relative(resolvedRepository, resolvedFolder);
  const treeRoot =
    inside === "" || (!inside.startsWith("..") && !path.isAbsolute(inside)) ? resolvedRepository : resolvedFolder;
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
  const preparedRepository = await getPreparedRepository(capabilities, folder, tree, treeRoot, modules);
  const frames = await bundleFrames(capabilities, getSourceMapsMemoized(capabilities).original);
  const node = nodeHost(capabilities, repository, [fileURLToPath(import.meta.url)]);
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
  if (preparedRepository.result._tag === "Left") {
    const left = preparedRepository.result.left;
    const theme = declared.themeSpecifier;
    if (
      theme != null &&
      left.some(
        (diagnostic) =>
          diagnostic.message === missingPackageMessage(theme) ||
          (diagnostic.location?.file === REPOSITORY_ENTRY && diagnostic.location.line === 1),
      )
    ) {
      return { _tag: "Left", left: missing("theme").diagnostics };
    }
    return { _tag: "Left", left: shown(left) };
  }
  const prepared = preparedRepository.result.right;
  const bundle = prepared.bundle;
  const exists = (file: string): boolean => capabilities.fs.existsSync(path.resolve(folder, file));
  const media = (file: string): MediaSource | null | undefined => {
    const first = file.startsWith("node_modules/") ? tree.diskPath(file) : path.resolve(repository, file);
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
  const loaded = await loadBuiltVideos(capabilities, bundle, host, prepared.load, options.rules);
  if (loaded._tag === "Left") {
    repositoryCache(capabilities).entries.delete(preparedRepository.key);
    await prepared.close();
    return loaded;
  }
  await using lazies = Lazy.scope();
  const listed = planned(capabilities, () =>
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
    return await loadProject(
      capabilities,
      listed.find((video) => video.id === id) ?? fault(`no listed video ${id}`),
      host,
    );
  });
  return await use({
    repository,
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

/** The one video of a command, from the workspace of an open repository: the video of the repository or
 * `--video` of its series, picked by the engine's `run-videos` only. Its chapters are not loaded. */
export async function selectVideo(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  built: Pick<BuiltRepository, "repository" | "declared" | "workspace">,
  pick: VideoPickOptions,
): Promise<LazyVideo> {
  const engine = await getEngineMemoized(capabilities);
  const videos = built.workspace.videos.map(({ id, draft }) => ({ id, draft: draft ?? false }));
  const [picked] = planned(capabilities, () =>
    engine.engine.runVideos(
      {
        command: pick.command,
        entry: path.relative(built.repository, built.declared.entry),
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

/** The one video of a command of `folder`, loaded through `withRepository` and picked by the engine's
 * `run-videos` only (`selectVideo`). Throws Problems when the repository or the pick fails. */
export async function pickVideo(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
  options: RepositoryLoadOptions & VideoPickOptions,
): Promise<LazyVideo> {
  const found = await withRepository(
    capabilities,
    repository,
    folder,
    options.includeDrafts,
    { rules: options.rules, folderLabel: options.folderLabel },
    async (built): Promise<Either<Diagnostic[], LazyVideo>> => ({
      _tag: "Right",
      right: await selectVideo(capabilities, built, options),
    }),
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

/** The findings of the lazy parts of the listed videos `ids` of an open repository, by id (ADR 16):
 * the `chapter-static-import` errors of the bundle (`partFindings`), the error of a thumbnail
 * module that does not load, and with `thumbnails` the errors of each thumbnail, drawn here
 * (`aula check`, ADR 10). It loads the chapters of `ids` only. */
export async function repositoryPartFindingsOf(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  built: BuiltRepository,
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
  const fromHost = relativeTo(built.repository);
  const partFindingsOf = await partFindings(capabilities, built.bundle, projects);
  const drawn = await Promise.all(
    projects.map(async (project): Promise<[string, Diagnostic[]]> => {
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

/** The findings of the lazy parts of the listed videos `ids` of `repository`, by id (ADR 16):
 * `repositoryPartFindingsOf` on the bundle of `repository`. It loads the chapters of `ids` only. */
export async function repositoryPartFindings(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  repository: string,
  includeDrafts: boolean,
  ids: readonly string[],
  thumbnails: boolean,
): Promise<Map<string, Diagnostic[]>> {
  const found = await withRepository(
    capabilities,
    repository,
    repository,
    includeDrafts,
    { rules: false, folderLabel: repository },
    async (built): Promise<Either<Diagnostic[], Map<string, Diagnostic[]>>> => ({
      _tag: "Right",
      right: await repositoryPartFindingsOf(capabilities, built, ids, thumbnails),
    }),
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

/** The videos of a repository and what it gives the site, after `resolveRepositoryProjects`. */
interface ResolvedRepository {
  root: LoadedWorkspace["root"];
  /** The `language` of the repository's `aula.json`. */
  language: NarrationLanguage;
  title: string;
  description: LoadedWorkspace["description"];
  series: LoadedWorkspace["series"];
  projects: LocalVideo[];
  bundle: WorkspaceBundle;
  inputs: string[];
  /** `bundle.voices` of the repository's aula.json: `"all"`, or the voices that `--copy-assets`
   * bundles besides the aula voice. */
  bundled: "all" | readonly string[];
  /** `cloud` of the root's aula.json: the aula-cloud install that the page loads the hosted files
   * from. */
  cloud: string | null | undefined;
}

/** The videos of the entry module of `repository` after draft filtering, with their chapters: one shared
 * path for web and site. Prints a skip line for each draft left out. Left with the diagnostics of
 * a repository that does not load, and the `chapter-static-import` errors (ADR 16). An empty `projects`
 * with skip lines means every video was a draft. The bundle keeps the drafts, and the page leaves
 * them out unless `includeDrafts`. */
export async function resolveRepositoryProjects(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability>,
  repository: string,
  includeDrafts: boolean,
): Promise<Either<Diagnostic[], ResolvedRepository>> {
  // The site lists each video with the first paragraph of its first chapter, so it loads the
  // chapters of each listed video. It draws no thumbnail: the page draws them. A chapter that loads
  // with the entry stops the site (ADR 16). `site` and `web` check nothing: the rules are empty.
  const resolved = await withRepository(
    capabilities,
    repository,
    repository,
    includeDrafts,
    { rules: false, folderLabel: repository },
    async (built): Promise<Either<Diagnostic[], BuiltRepository & { projects: LocalVideo[] }>> => {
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
  const run = { command: "site", entry: repository, series: workspace.root !== "video", includeDrafts, one: false };
  const videos = workspace.videos.map((video) => ({ id: video.id, draft: video.draft ?? false }));
  for (const { skip } of planned(capabilities, () => engine.engine.runVideos(run, videos)))
    if (skip != null) capabilities.log.out(skip);
  // The voices that `--copy-assets` bundles besides the aula voice (#1560): `bundle.voices` of the
  // repository's aula.json.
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
      cloud: declared.cloud,
    },
  };
}

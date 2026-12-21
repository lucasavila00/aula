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
  repositoryWarnings,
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
import { type DeclaredRepository, declaredRepository, writtenBundle } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import { bundleFrames, getSourceMapsMemoized } from "aula-video";
import {
  definedAt,
  error,
  type Diagnostic,
  type Either,
  fault,
  getEngineMemoized,
  Lazy,
  Problems,
  type Host,
  planned,
  settled,
  once,
  type AssetsCapability,
  type RunStorageCapability,
  type RunVideo,
} from "aula-engine";

import { getBundlerMemoized, nodeTree, type NodeTree } from "./bundler.ts";

import { tempFolder } from "./temp.ts";
import { repositoryHost } from "./video.ts";

/** What the videos of a repository load as: the options of a run that change the resolved videos. */
export interface RepositoryLoadOptions {
  /** Keep the `rules` of each theme (`aula check`, `preview`, `export`, `timeline`); false for
   * `aula build` and `aula dev`, which check nothing. */
  rules: boolean;
  /** How a missing `aula.json` names the folder; the repository folder itself when not given. */
  folderLabel?: string | null | undefined;
  /** The command of the run on the repository, whose videos the engine's `run-videos` picks
   * (`build` by default). */
  command?: string | null | undefined;
  /** The `--video <id>` of the run: one video of a series. */
  only?: string | null | undefined;
  /** True when the command needs one video. */
  one?: boolean | null | undefined;
}

/** What picks one video of a repository: the engine's `run-videos` only. */
export interface VideoPickOptions {
  command: string;
  only?: string | null | undefined;
  includeDrafts: boolean;
  one: boolean;
}

/** The videos of a repository as `aula build`, `aula dev`, and every command load them: the bundle of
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
  /** The `run-videos` result of the run that loaded the repository: each video with the skip
   * line of a draft. */
  run: readonly RunVideo[];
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

/** Drops the bundle of `folder` from the run and removes its scratch folder: `aula dev` calls it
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

/** Runs `task` on the repository `folder` (absolute), with its files named from `repository` (the working
 * directory), its listed videos and their host. Gives Left with `no-aula-json` when the repository has
 * no `aula.json`, `bad-entry` naming its `aula.json` when a declared entry or theme module does
 * not exist, and the errors of the bundle. The bundle is built one time in the run. */
export async function withRepository<T>(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
  includeDrafts: boolean,
  options: RepositoryLoadOptions,
  task: (built: BuiltRepository) => Promise<Either<Diagnostic[], T>>,
): Promise<Either<Diagnostic[], T>> {
  const declared = await declaredRepository(capabilities, repository, folder);
  if (declared == null) {
    const label = options.folderLabel ?? (path.relative(repository, folder) || ".");
    return { _tag: "Left", left: [noAulaJson(label)] };
  }
  const engine = await getEngineMemoized(capabilities);
  const shownFile = path.relative(repository, declared.file) || declared.file;
  const plan = engine.site.planRepository({
    shown: shownFile,
    repository,
    folder: declared.folder,
    entry: declared.entry,
    entryWritten: declared.entryWritten,
    theme: declared.theme,
    themeWritten: declared.themeWritten,
    themeSpecifier: declared.themeSpecifier,
    entryExists: capabilities.fs.existsSync(declared.entry),
    themeExists: declared.theme == null || capabilities.fs.existsSync(declared.theme),
  });
  if (plan.missing != null) return { _tag: "Left", left: [plan.missing] };
  const treeRoot = plan.treeRoot;
  const tree = nodeTree(capabilities, treeRoot);
  const rel = (at: string): string => path.relative(treeRoot, at).split(path.sep).join("/");
  const modules: DeclaredModules = {
    file: rel(declared.file),
    entryWritten: declared.entryWritten,
    themeWritten: declared.themeWritten,
    entryPath: plan.entryPath,
    themePath: plan.themePath,
    themeIsPackage: declared.themeSpecifier != null,
    language: declared.language,
    warningsAreErrors: declared.warningsAreErrors,
  };
  const preparedRepository = await getPreparedRepository(capabilities, folder, tree, treeRoot, modules);
  const frames = await bundleFrames(capabilities, getSourceMapsMemoized(capabilities).original);
  const host = repositoryHost(capabilities, repository, declared.folder, {
    frames,
    tree,
    glue: [fileURLToPath(import.meta.url)],
  });
  const shown = (left: readonly Diagnostic[]): Diagnostic[] =>
    left.map((d) =>
      d.location == null
        ? d
        : { ...d, location: { ...d.location, file: host.name(d.location.file) ?? d.location.file } },
    );
  if (preparedRepository.result._tag === "Left") {
    const left = preparedRepository.result.left;
    const themeError = engine.site.repositoryThemeError(
      left,
      shownFile,
      declared.themeWritten,
      declared.themeSpecifier,
    );
    if (themeError != null) return { _tag: "Left", left: [themeError] };
    return { _tag: "Left", left: shown(left) };
  }
  const prepared = preparedRepository.result.right;
  const bundle = prepared.bundle;
  const loaded = await loadBuiltVideos(capabilities, bundle, host, prepared.load, options.rules);
  if (loaded._tag === "Left") {
    repositoryCache(capabilities).entries.delete(preparedRepository.key);
    await prepared.close();
    return loaded;
  }
  const run = planned(capabilities, () =>
    engine.engine.runVideos(
      {
        command: options.command ?? "build",
        entry: plan.entryName,
        series: loaded.right.root !== "video",
        ...(options.only == null ? {} : { only: options.only }),
        includeDrafts,
        one: options.one ?? false,
      },
      loaded.right.videos.map((video) => ({ id: video.id, draft: video.draft ?? false })),
    ),
  );
  const listed = run
    .filter((video) => !video.skip)
    .map(({ id }) => loaded.right.videos.find((video) => video.id === id) ?? fault(`no listed video ${id}`));
  if (declared.cloud != null) {
    const problems = listed.flatMap((video) => {
      const { narrator, preNarrators } = video.theme.narration;
      if (!narrator.startsWith("cloud-"))
        return [
          error(
            `The video ${video.id} needs a cloud initial narrator because aula.json sets cloud. Choose a cloud voice from the install with the voices tool.`,
            { code: "cloud-initial-narrator" },
          ),
        ];
      if (preNarrators != null && !preNarrators.includes(narrator))
        return [error(`Include ${narrator} in preNarrators for ${video.id}.`, { code: "narrator-not-pre-narrated" })];
      const local = preNarrators?.find((id) => !id.startsWith("cloud-"));
      if (local != null)
        return [
          error(
            `the video ${video.id} pre-narrates the local voice ${local}: a local voice narrates live in the full player.`,
            { code: "cloud-local-pre-narrator", hint: "Remove it from preNarrators." },
          ),
        ];
      return [];
    });
    if (problems.length > 0) return { _tag: "Left", left: problems };
  }
  await using lazies = Lazy.scope();
  const project = lazies.keyed(async (id: string): Promise<Either<Diagnostic[], LocalVideo>> => {
    return await loadProject(
      capabilities,
      listed.find((video) => video.id === id) ?? fault(`no listed video ${id}`),
      host,
    );
  });
  return await task({
    repository,
    treeRoot,
    declared,
    bundle,
    inputs: prepared.inputs,
    workspace: loaded.right,
    ids: listed.map((video) => video.id),
    run,
    project,
    host,
  });
}

/** The one video of a run of an open repository, as the engine's `run-videos` picked it when the
 * repository loaded (`BuiltRepository.run`). Its chapters are not loaded. */
export function selectVideo(built: Pick<BuiltRepository, "workspace" | "run">): LazyVideo {
  const picked = built.run.filter((video) => !video.skip);
  const first = picked[0];
  if (picked.length !== 1 || first == null) throw new Error("aula: the engine picked no one video");
  const found = built.workspace.videos.find((video) => video.id === first.id);
  if (found == null) throw new Error(`aula: no listed video ${first.id}`);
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
    {
      rules: options.rules,
      folderLabel: options.folderLabel,
      command: options.command,
      only: options.only,
      one: options.one,
    },
    async (built): Promise<Either<Diagnostic[], LazyVideo>> => ({
      _tag: "Right",
      right: selectVideo(built),
    }),
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

/** The findings of the lazy parts of the listed videos `ids` of an open repository, by id (ADR 16):
 * the `chapter-static-import` errors of the bundle (`partFindings`), the error of a thumbnail
 * module that does not load, and with `thumbnails` the errors of each thumbnail, drawn here
 * (`aula check`, ADR 10). It loads the chapters of `ids` only. With `scenes`, it also keeps the
 * bytes of each thumbnail scene. */
export async function repositoryPartFindingsOf(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  built: BuiltRepository,
  ids: readonly string[],
  thumbnails: boolean,
  scenes?: Map<string, Uint8Array> | null | undefined,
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
  const engine = await getEngineMemoized(capabilities);
  const partFindingsOf = await partFindings(capabilities, built.bundle, projects);
  const drawn = await Promise.all(
    projects.map(async (project): Promise<[string, Diagnostic[]]> => {
      const parts = partFindingsOf.get(project.id) ?? [];
      const module = await project.thumbnailModule();
      let moduleLeft: Diagnostic[] = [];
      let sceneLeft: Diagnostic[] = [];
      if (module._tag === "Left") moduleLeft = module.left;
      else if (thumbnails) {
        const scene = project.thumbnail(module.right);
        if (scene._tag === "Left") sceneLeft = scene.left;
        else scenes?.set(project.id, new Uint8Array(scene.right));
      }
      const findings = engine.engine.partFindings(
        parts,
        moduleLeft,
        sceneLeft,
        built.treeRoot,
        built.repository,
        built.declared.folder,
      );
      return [project.id, findings];
    }),
  );
  return new Map(drawn);
}

/** The warnings of the repository layout and imports of `built` (`repository-layout`,
 * `repository-import`): none for a repository of one video. `ids` are the checked videos whose
 * chapters are already loaded (`LocalVideo`); the other listed videos contribute their id, module
 * and `AulaVideo` call. */
export async function repositoryLayoutWarnings(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  built: BuiltRepository,
  ids: readonly string[],
): Promise<Diagnostic[]> {
  if (built.workspace.root === "video") return [];
  const loaded = new Map<string, LocalVideo>();
  for (const id of ids) {
    const project = await built.project(id);
    if (project._tag === "Right") loaded.set(id, project.right);
  }
  const relative = (at: string): string => path.relative(built.treeRoot, at).split(path.sep).join("/");
  const videos = built.workspace.videos.map((video) => {
    const project = loaded.get(video.id);
    if (project != null) return project;
    const at = definedAt(video, built.host);
    return {
      id: video.id,
      file: at.file,
      place: { file: at.file, line: at.line, col: at.col },
      chapterPlaces: [],
    };
  });
  return repositoryWarnings(capabilities, built.bundle, videos, {
    entry: relative(built.declared.entry),
    theme: built.declared.theme == null ? null : relative(built.declared.theme),
    series: true,
    root: relative(built.declared.folder),
  });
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
  /** `bundle.voices` of the repository's aula.json: `"all"`, or the voices that `--copy-cdn`
   * bundles besides the aula voice. */
  bundled: "all" | readonly string[];
  /** `cloud` of the root's aula.json: the aula-cloud install that the page loads the hosted files
   * from. */
  cloud: string | null | undefined;
}

/** The videos of the entry module of `repository` after draft filtering, with their chapters: one shared
 * path for `dev` and `build`. Left with the diagnostics of a repository that does not load, and the
 * `chapter-static-import` errors (ADR 16). An empty `projects` means every video was a draft. The
 * bundle keeps the drafts, and the page leaves them out unless `includeDrafts`. */
export async function resolveRepositoryProjects(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  repository: string,
  includeDrafts: boolean,
): Promise<Either<Diagnostic[], ResolvedRepository>> {
  // The site lists each video with the first paragraph of its first chapter, so it loads the
  // chapters of each listed video. It draws no thumbnail: the page draws them. A chapter that loads
  // with the entry stops the site (ADR 16). This load checks nothing: the rules are empty.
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
  // The voices that `--copy-cdn` bundles besides the aula voice (#1560): `bundle.voices` of the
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

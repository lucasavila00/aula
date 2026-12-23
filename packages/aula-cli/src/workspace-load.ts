// Load the videos of a repository the way the page does: from the canonical `WorkspaceBundle` of the
// synthetic entry that its `aula.json` declares, split at each `import()` (ADR 16). The host is the
// compiler frontend: it bundles the repository with esbuild, writes the files to a scratch folder and
// imports them (`repositoryModules`). Every command loads the repository through `withRepository`, which keeps the one bundle and
// its scratch files for the run in `runStorage`.
//
// The host reads the files of the repository for `exists` and `media`, and names each file of the
// bundle from the working directory; its stack frames map back to the
// files of the tree through the source map of the bundle. One resolver turns a repository folder into
// the list of videos; the engine's `run-videos` filters drafts.

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";
import { type LazyVideo, type NarrationLanguage, repositoryFindings, rulesOf } from "@beff/aula";

import {
  bundleWorkspace,
  partFindings,
  repositoryFacts,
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
import { type DeclaredRepository, declaredRepository, type SiteCapability, writtenBundle } from "aula-project/program";
import type { FsCapability } from "aula-voice/program";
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
  type TreeFile,
} from "aula-engine";

import { getBundlerMemoized, diskTree, type DiskTree } from "./bundler.ts";
import type { RepositoryModulesCapability } from "./capabilities.ts";

import { tempFolder } from "./temp.ts";
import { repositoryHost } from "./video.ts";

/** What the videos of a repository load as: the options of a run that change the resolved videos. */
export interface RepositoryLoadOptions {
  /** Keep the `rules` of each theme (`aula check`, `preview`, `export`, `timeline`); false for
   * `aula build`, which checks nothing. */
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

/** The videos of a repository as every command loads them: the bundle of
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

/** A bundle of one repository, written to its scratch folder: the files stay until the run ends, so the lazy thunks of its videos still import them. */
interface PreparedRepository {
  key: string;
  bundle: WorkspaceBundle;
  inputs: string[];
  load: LoadFile;
  close(): Promise<void>;
}

/** The bundles of the repositories of one run, kept in `runStorage`. */
class RepositoryCache implements AsyncDisposable {
  readonly entries = new Map<string, Promise<Either<Diagnostic[], PreparedRepository>>>();

  async [Symbol.asyncDispose](): Promise<void> {
    const entries = [...this.entries.values()];
    this.entries.clear();
    for (const entry of entries) {
      const result = await settled(entry);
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

/** Builds and writes the bundle of the repository `folder` for the scratch folder of a prepared repository. */
async function prepareRepository(
  capabilities: Capabilities<FsCapability | RepositoryModulesCapability | RunStorageCapability | SiteCapability>,
  folder: string,
  tree: DiskTree,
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
  const scratch = await tempFolder(capabilities, path.join(capabilities.repositoryModules.folder, "aula-workspace-"));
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
      (code) => capabilities.site.linkBundle(code, Object.entries(capabilities.repositoryModules.provided)),
      capabilities.repositoryModules.load,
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
  capabilities: Capabilities<FsCapability | RepositoryModulesCapability | RunStorageCapability | SiteCapability>,
  folder: string,
  tree: DiskTree,
  treeRoot: string,
  modules: DeclaredModules,
): Promise<{ key: string; result: Either<Diagnostic[], PreparedRepository> }> {
  const key = `${path.resolve(folder)}|${path.resolve(treeRoot)}|${JSON.stringify(modules)}`;
  const cache = repositoryCache(capabilities);
  const existing = cache.entries.get(key);
  if (existing != null) return { key, result: await existing };
  const promise = prepareRepository(capabilities, folder, tree, modules, key);
  cache.entries.set(key, promise);
  return { key, result: await promise };
}

/** Runs `task` on the repository `folder` (absolute), with its files named from `repository` (the working
 * directory), its listed videos and their host. Gives Left with `no-aula-json` when the repository has
 * no `aula.json`, `bad-entry` naming its `aula.json` when a declared entry or theme module does
 * not exist, and the errors of the bundle. The bundle is built one time in the run. */
export async function withRepository<T>(
  capabilities: Capabilities<
    AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | SiteCapability
  >,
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
  const plan = capabilities.site.planRepository({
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
  const tree = diskTree(capabilities, treeRoot);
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
    const themeError = capabilities.site.repositoryThemeError(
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

/** The files and the folders of the repository `folder`, by their paths from it, in the order of their
 * paths. It leaves out `node_modules`, each name that starts with a dot, and each folder that has its
 * own `aula.json`: that is another repository. */
async function repositoryFiles(capabilities: Capabilities<FsCapability>, folder: string): Promise<TreeFile[]> {
  const found: TreeFile[] = [];
  const read = async (inside: string): Promise<void> => {
    for (const entry of await capabilities.fs.readdir(path.join(folder, inside), { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const at = path.posix.join(inside, entry.name);
      if (!entry.isDirectory()) found.push({ path: at, kind: "file" });
      else if (!capabilities.fs.existsSync(path.join(folder, at, "aula.json"))) {
        found.push({ path: at, kind: "folder" });
        await read(at);
      }
    }
  };
  await read("");
  return found.toSorted((a, b) => (a.path < b.path ? -1 : 1));
}

/** The findings of the `repository` hooks of the rules of the themes of `built`. `ids` are the checked
 * videos, whose chapters are already loaded: another video gives its module and no chapter. */
export async function repositoryRuleFindings(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  built: BuiltRepository,
  ids: readonly string[],
): Promise<Diagnostic[]> {
  const { declared, treeRoot } = built;
  const relative = (at: string): string => path.relative(treeRoot, at).split(path.sep).join("/");
  return await repositoryFindings(rulesOf(built.workspace.videos), declared.language, async () => {
    const videos = await Promise.all(
      built.workspace.videos.map(async (video) => {
        const project = ids.includes(video.id) ? await built.project(video.id) : null;
        if (project?._tag === "Right") return project.right;
        const at = definedAt(video, built.host);
        return {
          id: video.id,
          file: at.file,
          place: { file: at.file, line: at.line, col: at.col },
          chapterPlaces: [],
        };
      }),
    );
    return await repositoryFacts(
      capabilities,
      built.bundle,
      videos,
      {
        entry: relative(declared.entry),
        theme: declared.theme == null ? undefined : relative(declared.theme),
        singleVideo: built.workspace.root === "video",
        root: relative(declared.folder),
        treeRoot: path.resolve(treeRoot),
        cwd: path.resolve(built.repository),
      },
      await repositoryFiles(capabilities, declared.folder),
    );
  });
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

/** The videos of the entry module of `repository` after draft filtering, with their chapters: for
 * `aula build`. Left with the diagnostics of a repository that does not load, and the
 * `chapter-static-import` errors (ADR 16). An empty `projects` means every video was a draft. The
 * bundle keeps the drafts, and the page leaves them out unless `includeDrafts`. */
export async function resolveRepositoryProjects(
  capabilities: Capabilities<
    AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | SiteCapability
  >,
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

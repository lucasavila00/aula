// Load the videos of a repository the way the page does: from the canonical `RepositoryBundle` of the
// synthetic entry that its `aula.json` declares, split at each `import()` (ADR 16). The host is the
// compiler frontend: it bundles the repository, starts the check of its types (`typeCheck`), writes the files to a scratch folder and
// imports them (`repositoryModules`). Every command loads the repository through `withRepository`, which keeps the one bundle and
// its scratch files for the run in `runStorage`.
//
// The host reads the files of the repository for `exists` and `media`, and names each file of the
// bundle from the working directory; its stack frames map back to the
// files of the tree through the source map of the bundle. One resolver turns a repository folder into
// the list of videos; the engine's `run-videos` picks those of the run.

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import { type LazyVideo, type NarrationLanguage, repositoryFindings, rulesOf } from "@beff/aula";

import {
  bundleRepository,
  partFindings,
  repositoryFacts,
  declaredEntry,
  drawingEntry,
  drawingScene,
  noAulaJson,
  SOURCE_PREFIX,
  STDIN,
  type DeclaredModules,
  type RepositoryEntry,
  type StdinCode,
  type BundleCapability,
  loadBuiltVideos,
  type LoadedRepository,
  type LoadFile,
  loadProject,
  type LocalVideo,
} from "aula-project";
import {
  type DeclaredRepository,
  declaredRepository,
  fileAt,
  loadWritten,
  type SiteCapability,
  writtenBundle,
} from "aula-project/program";
import type { RepositoryBundle } from "aula-engine/site";
import type { FsCapability } from "aula-voice/program";
import { bundleFrames, getSourceMapsMemoized } from "aula-video";
import {
  definedAt,
  type Diagnostic,
  type Either,
  fault,
  textEngine,
  getEngineMemoized,
  Lazy,
  Problems,
  type Host,
  planned,
  settled,
  once,
  type AssetsCapability,
  type RunStorageCapability,
  type SceneFile,
  wrongArgument,
} from "aula-engine";

import type { RepositoryModulesCapability, TypeCheckCapability } from "./capabilities.ts";

import { tempFolder } from "./temp.ts";
import { repositoryHost } from "./video.ts";

/** The commands that load the videos of a repository, and whether each one checks their types while their code runs
 * (ADR 51). A command of an author does. `aula mix` is a step of a host on a repository that `aula build` accepted, in
 * another process: it does not check the same files again. */
const CHECKS_TYPES = {
  check: true,
  timeline: true,
  preview: true,
  export: true,
  build: true,
  mix: false,
};
export type RepositoryCommand = keyof typeof CHECKS_TYPES;

/** What the videos of a repository load as: the options of a run that change the resolved videos. */
export interface RepositoryLoadOptions {
  /** Keep the `rules` of each theme (`aula check`, `preview`, `export`, `timeline`); false for
   * `aula build`, which checks nothing. */
  rules: boolean;
  /** How a missing `aula.json` names the folder; the repository folder itself when not given. */
  folderLabel?: string | null | undefined;
  /** The command of the run on the repository: the engine's `run-videos` picks its videos, and `CHECKS_TYPES` says
   * if it checks their types. */
  command: RepositoryCommand;
  /** The `--video <id>` of the run: one video of a playlist. */
  only?: string | null | undefined;
  /** True when the command needs one video. */
  one?: boolean | null | undefined;
  /** True for `aula build --prebuilt`: a prebuilt voice that this computer cannot speak is an error. */
  prebuilt?: boolean | null | undefined;
}

/** The videos of a repository as every command loads them: the bundle of
 * its entry module, the bundle's files written to a scratch folder and imported. */
export interface BuiltRepository {
  /** The working directory: the host names files from it. */
  repository: string;
  /** The folder of the tree of the bundle. */
  treeRoot: string;
  declared: DeclaredRepository;
  bundle: RepositoryBundle;
  loaded: LoadedRepository;
  /** The ids of the videos of the run that loaded the repository (`run-videos`), in order. */
  ids: readonly string[];
  /** The video of the run `id` with its chapters (`loadProject`): a keyed lazy (ADR 17), so a video's
   * chapters load once, and only when a step needs them. Left with its diagnostics when it does not
   * load. Throws the errors of its chapter modules. */
  project(id: string): Promise<Either<Diagnostic[], LocalVideo>>;
  host: Host;
  /** What another isolate loads the same videos from. */
  copy: RepositoryCopy;
}

/** The files of a bundle on the disk: their folder, and the path and the source map of each one. */
interface WrittenFiles {
  folder: string;
  files: { at: string; map: string }[];
}

/** The videos of an open repository as data, for another isolate (`loadCopy`): the files of its bundle are on the
 * disk. */
export interface RepositoryCopy {
  /** The working directory. */
  repository: string;
  /** The folder of the tree of the bundle. */
  treeRoot: string;
  /** The folder of `aula.json`. */
  folder: string;
  language: NarrationLanguage;
  /** Whether each theme keeps its `rules`. */
  rules: boolean;
  bundle: WrittenFiles & { entry: string };
}

/** A bundle of one repository, written to its scratch folder: the files stay until the run ends, so the lazy thunks of its videos still import them. */
interface PreparedRepository {
  key: string;
  bundle: RepositoryBundle;
  load: LoadFile;
  files: WrittenFiles;
  close(): Promise<void>;
}

/** The bundles of the repositories of one run, kept in `runStorage`. */
class RepositoryCache implements AsyncDisposable {
  readonly entries = new Map<string, Promise<Either<Diagnostic[], PreparedRepository>>>();
  /** The type errors of the videos (`TypeCheck.start`): one check in a run. */
  typeErrors: Promise<readonly Diagnostic[]> | null | undefined = null;

  async [Symbol.asyncDispose](): Promise<void> {
    const entries = [...this.entries.values()];
    this.entries.clear();
    for (const entry of entries) {
      const result = await settled(entry);
      if (result._tag === "Right" && result.right._tag === "Right") await result.right.right.close();
    }
  }
}

/** The one cache of the run: the run closes it when it ends. */
const getRepositoryCacheMemoized = (capabilities: Capabilities<RunStorageCapability>): RepositoryCache =>
  once(capabilities, "repository-cache", () => new RepositoryCache());

/** Builds and writes the bundle of the repository `folder` for the scratch folder of a prepared repository. */
async function prepareRepository(
  capabilities: Capabilities<
    BundleCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | SiteCapability
  >,
  treeRoot: string,
  entry: RepositoryEntry,
  key: string,
): Promise<Either<Diagnostic[], PreparedRepository>> {
  const bundled = await bundleRepository(capabilities, path.resolve(treeRoot), entry);
  if (bundled._tag === "Left") return bundled;
  const scratch = await tempFolder(capabilities, path.join(capabilities.repositoryModules.folder, "aula-repository-"));
  const scratchPath = scratch.path;
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await scratch[Symbol.asyncDispose]();
  };
  const files: WrittenFiles = { folder: path.join(scratchPath, "bundle"), files: [] };
  const written = await settled(
    writtenBundle(
      capabilities,
      files.folder,
      bundled.right.files,
      (code) => capabilities.site.linkBundle(code, Object.entries(capabilities.repositoryModules.provided)),
      capabilities.repositoryModules.load,
      (at, map) => void files.files.push({ at, map }),
    ),
  );
  if (written._tag === "Left") {
    await close();
    throw written.left;
  }
  addSourceMaps(capabilities, files);
  return {
    _tag: "Right",
    right: { key, bundle: bundled.right, load: written.right, files, close },
  };
}

/** Maps the frames of an error in the files of a bundle back through their source maps. */
function addSourceMaps(capabilities: Capabilities<RunStorageCapability>, { files }: WrittenFiles): void {
  const maps = getSourceMapsMemoized(capabilities);
  for (const { at, map } of files) {
    maps.add(pathToFileURL(at).href, map, SOURCE_PREFIX);
    maps.add(at, map, SOURCE_PREFIX);
  }
}

/** The host of the repository `folder` (that of its `aula.json`), whose code runs from its bundle. */
async function builtHost(
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
  treeRoot: string,
): Promise<Host> {
  const frames = await bundleFrames(capabilities, getSourceMapsMemoized(capabilities).original);
  return repositoryHost(capabilities, repository, folder, { frames, treeRoot, glue: [fileURLToPath(import.meta.url)] });
}

/** The videos of `copy`, in another isolate than the one that opened the repository, with their host and with the text
 * data of their language. The first isolate reported each error of this load. */
export async function loadCopy(
  capabilities: Capabilities<AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability>,
  copy: RepositoryCopy,
): Promise<{ videos: readonly LazyVideo[]; host: Host }> {
  const host = await builtHost(capabilities, copy.repository, copy.folder, copy.treeRoot);
  addSourceMaps(capabilities, copy.bundle);
  const load = loadWritten(copy.bundle.folder, capabilities.repositoryModules.load);
  const loaded = await loadBuiltVideos(capabilities, copy.bundle, host, load, copy.rules);
  if (loaded._tag === "Left") throw new Problems(loaded.left);
  await textEngine(capabilities, copy.language);
  return { videos: loaded.right.videos, host };
}

/** Checks the types of the entry of the bundle. It ends when they are correct. */
async function checkTypes(
  capabilities: Capabilities<LogCapability | TypeCheckCapability>,
  { bundle: { broken, found, files }, files: { folder } }: PreparedRepository,
): Promise<void> {
  capabilities.log.progress?.("checking the types");
  const parts = files.flatMap(({ path: file, module }): [string, string][] =>
    module == null ? [] : [[pathToFileURL(fileAt(folder, file)).href, module]],
  );
  await capabilities.typeCheck.bundled({ broken, found, parts });
}

/** The bundle of the repository of `folder`: one time in the run for its entry module, with its
 * files written to a scratch folder and mapped back through their source maps. */
async function getPreparedRepository(
  capabilities: Capabilities<
    BundleCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | SiteCapability
  >,
  folder: string,
  treeRoot: string,
  entry: RepositoryEntry,
): Promise<{ key: string; result: Either<Diagnostic[], PreparedRepository> }> {
  const key = `${path.resolve(folder)}|${path.resolve(treeRoot)}|${JSON.stringify(entry)}`;
  const cache = getRepositoryCacheMemoized(capabilities);
  const existing = cache.entries.get(key);
  if (existing != null) return { key, result: await existing };
  const promise = prepareRepository(capabilities, treeRoot, entry, key);
  cache.entries.set(key, promise);
  return { key, result: await promise };
}

/** What `withBundle` uses. */
type BundleCapabilities =
  | AssetsCapability
  | BundleCapability
  | FsCapability
  | LogCapability
  | RepositoryModulesCapability
  | RunStorageCapability
  | SiteCapability
  | TypeCheckCapability;

/** A repository whose bundle is made and is on the disk: no code of it ran. */
interface OpenBundle {
  declared: DeclaredRepository;
  /** The folder of the tree of the bundle. */
  treeRoot: string;
  /** The display path of the entry module that `aula.json` names. */
  entryName: string;
  host: Host;
  prepared: PreparedRepository;
}

/** Runs `task` on the bundle of the repository `folder` (absolute), with its files named from `repository` (the working
 * directory). `entryOf` gives the entry module of the bundle from the modules that `aula.json` declares and the root of the
 * tree. Gives Left with `no-aula-json` when the repository has
 * no `aula.json`, `bad-entry` naming its `aula.json` when a declared entry or theme module does
 * not exist or is not in the folder of `aula.json`, and the errors of the bundle and of the types. The bundle is built one
 * time in the run. */
async function withBundle<T>(
  capabilities: Capabilities<BundleCapabilities>,
  repository: string,
  folder: string,
  options: { readonly folderLabel?: string | null | undefined; readonly checksTypes: boolean },
  entryOf: (modules: DeclaredModules, treeRoot: string) => RepositoryEntry,
  task: (open: OpenBundle) => Promise<Either<Diagnostic[], T>>,
): Promise<Either<Diagnostic[], T>> {
  const declared = await declaredRepository(capabilities, repository, folder);
  if (declared == null) {
    const label = options.folderLabel ?? (path.relative(repository, folder) || ".");
    return { _tag: "Left", left: [noAulaJson(label)] };
  }
  const shownFile = path.relative(repository, declared.file) || declared.file;
  const plan = capabilities.site.planRepository({
    shown: shownFile,
    repository,
    folder: declared.folder,
    entry: declared.entry,
    entryWritten: declared.entryWritten,
    theme: declared.theme,
    themeWritten: declared.themeWritten,
    entryExists: capabilities.fs.existsSync(declared.entry),
    themeExists: capabilities.fs.existsSync(declared.theme),
  });
  if (plan.problem != null) return { _tag: "Left", left: [plan.problem] };
  const treeRoot = plan.treeRoot;
  const rel = (at: string): string => path.relative(treeRoot, at).split(path.sep).join("/");
  const modules: DeclaredModules = {
    file: rel(declared.file),
    entryWritten: declared.entryWritten,
    themeWritten: declared.themeWritten,
    entryPath: plan.entryPath,
    themePath: plan.themePath,
    language: declared.language,
    warningsAreErrors: declared.warningsAreErrors,
  };
  const entry = entryOf(modules, treeRoot);
  const host = await builtHost(capabilities, repository, declared.folder, treeRoot);
  const shown = (left: readonly Diagnostic[]): Diagnostic[] =>
    left.map((d) =>
      d.location == null
        ? d
        : { ...d, location: { ...d.location, file: host.name(d.location.file) ?? d.location.file } },
    );
  const cache = getRepositoryCacheMemoized(capabilities);
  const checksTypes = options.checksTypes && cache.typeErrors == null;
  if (checksTypes) cache.typeErrors = capabilities.typeCheck.start({ root: treeRoot, ...entry });
  const typeErrors = async (errors: Promise<readonly Diagnostic[]>): Promise<Either<Diagnostic[], T>> => ({
    _tag: "Left",
    left: shown(await errors),
  });
  const load = async (): Promise<Either<Diagnostic[], T>> => {
    const preparedRepository = await getPreparedRepository(capabilities, folder, treeRoot, entry);
    if (preparedRepository.result._tag === "Left") {
      return { _tag: "Left", left: shown(preparedRepository.result.left) };
    }
    const prepared = preparedRepository.result.right;
    if (checksTypes) await checkTypes(capabilities, prepared);
    return await task({ declared, treeRoot, entryName: plan.entryName, host, prepared });
  };
  // A type error leaves `load` at its `import()`: the code of the module does not run.
  return await (cache.typeErrors == null ? load() : Promise.race([typeErrors(cache.typeErrors), load()]));
}

/** Runs `task` on the scene of the object that the code `text` gives (`drawingScene`): a module in the folder
 * `repository` (the working directory) of the repository `folder`. Gives Left as `withBundle` does, and with the errors of
 * the code. It loads no video. */
export async function loadDrawing(
  capabilities: Capabilities<BundleCapabilities>,
  repository: string,
  folder: string,
  text: string,
): Promise<Either<Diagnostic[], SceneFile>> {
  let code: StdinCode | null | undefined;
  return await withBundle(
    capabilities,
    repository,
    folder,
    { checksTypes: true },
    (modules, treeRoot) => {
      const at = path.relative(treeRoot, path.join(repository, STDIN)).split(path.sep).join("/");
      if (at.startsWith("../"))
        throw wrongArgument(
          `the current folder is not in ${folder}, the folder of --repository`,
          "run aula draw in the folder of aula.json: a path in the code starts at the current folder",
        );
      code = { path: at, text };
      return drawingEntry(modules, code);
    },
    async ({ host, prepared: { bundle, load } }) =>
      drawingScene(capabilities, bundle, code ?? fault("no code of the drawing", "report it"), host, load),
  );
}

/** Runs `task` on the repository `folder` (absolute), with its files named from `repository` (the working
 * directory), its listed videos and their host. Gives Left as `withBundle` does, and with the errors of the videos. */
export async function withRepository<T>(
  capabilities: Capabilities<BundleCapabilities>,
  repository: string,
  folder: string,
  options: RepositoryLoadOptions,
  task: (built: BuiltRepository) => Promise<Either<Diagnostic[], T>>,
): Promise<Either<Diagnostic[], T>> {
  const engine = await getEngineMemoized(capabilities);
  const { folderLabel, command } = options;
  const bundled = { folderLabel, checksTypes: CHECKS_TYPES[command] };
  return await withBundle(capabilities, repository, folder, bundled, declaredEntry, async (open) => {
    const { declared, treeRoot, entryName, host, prepared } = open;
    const { bundle } = prepared;
    capabilities.log.progress?.("loading the videos");
    const loaded = await loadBuiltVideos(capabilities, bundle, host, prepared.load, options.rules);
    if (loaded._tag === "Left") {
      getRepositoryCacheMemoized(capabilities).entries.delete(prepared.key);
      await prepared.close();
      return loaded;
    }
    // The script of a video comes from the text of its chapters, which needs the text data of its language.
    await textEngine(capabilities, declared.language);
    const ids = planned(capabilities, () =>
      engine.engine.runVideos(
        {
          command: options.command,
          entry: entryName,
          playlist: loaded.right.root !== "video",
          ...(options.only == null ? {} : { only: options.only }),
          one: options.one ?? false,
        },
        loaded.right.videos.map((video) => video.id),
      ),
    );
    const listed = ids.map(
      (id) => loaded.right.videos.find((video) => video.id === id) ?? fault(`no listed video ${id}`),
    );
    if (options.prebuilt === true) {
      const problems = listed.flatMap((video) => {
        const { narrator, prebuiltVoices } = video.theme.narration;
        return capabilities.site.notLive(prebuiltVoices ?? [narrator], declared.language) ?? [];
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
      loaded: loaded.right,
      ids,
      project,
      host,
      copy: {
        repository,
        treeRoot,
        folder: declared.folder,
        language: declared.language,
        rules: options.rules,
        bundle: { ...prepared.files, entry: bundle.entry },
      },
    });
  });
}

/** The one video of a run of an open repository, as the engine's `run-videos` picked it when the
 * repository loaded (`BuiltRepository.ids`). Its chapters are not loaded. */
export function selectVideo(built: Pick<BuiltRepository, "loaded" | "ids">): LazyVideo {
  const first = built.ids[0];
  if (built.ids.length !== 1 || first == null) throw new Error("aula: the engine picked no one video");
  const found = built.loaded.videos.find((video) => video.id === first);
  if (found == null) throw new Error(`aula: no listed video ${first}`);
  return found;
}

/** What the lazy parts of a video give a check: their findings, and the thumbnail (null with an error in it). */
interface CheckedParts {
  findings: Diagnostic[];
  thumbnail: SceneFile | null | undefined;
}

/** The lazy parts of the listed videos `ids` of an open repository, by id (ADR 16): the `chapter-static-import` errors of
 * the bundle (`partFindings`), and the thumbnail, drawn here (ADR 10), with the errors of its module and of its
 * drawing. It loads the chapters of `ids` only. */
export async function repositoryPartsOf(
  capabilities: Capabilities<AssetsCapability | LogCapability | RunStorageCapability>,
  built: BuiltRepository,
  ids: readonly string[],
): Promise<Map<string, CheckedParts>> {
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
  const modules = await Promise.all(
    projects.map(async (project) => ({ project, module: await project.thumbnailModule() })),
  );
  return new Map(
    modules.map(({ project, module }, at): [string, CheckedParts] => {
      const drawn = module._tag === "Left" ? null : project.thumbnail(module.right);
      capabilities.log.working?.(`drew ${String(at + 1)}/${String(modules.length)} thumbnails`);
      const findings = engine.engine.partFindings(
        partFindingsOf.get(project.id) ?? [],
        module._tag === "Left" ? module.left : [],
        drawn?._tag === "Left" ? drawn.left : [],
        built.treeRoot,
        built.repository,
        built.declared.folder,
      );
      return [project.id, { findings, thumbnail: drawn?._tag === "Right" ? drawn.right : null }];
    }),
  );
}

/** The paths of the files of the repository `folder`, from it, in their order. It leaves out
 * `node_modules`, each name that starts with a dot, and each folder that has its own `aula.json`: that
 * is another repository. */
async function repositoryFiles(capabilities: Capabilities<FsCapability>, folder: string): Promise<string[]> {
  const found: string[] = [];
  const read = async (inside: string): Promise<void> => {
    for (const entry of await capabilities.fs.readdir(path.join(folder, inside), { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const at = path.posix.join(inside, entry.name);
      if (!entry.isDirectory()) found.push(at);
      else if (!capabilities.fs.existsSync(path.join(folder, at, "aula.json"))) await read(at);
    }
  };
  await read("");
  return found.toSorted((a, b) => (a < b ? -1 : 1));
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
  return await repositoryFindings(rulesOf(built.loaded.videos), declared.language, async () => {
    const videos = await Promise.all(
      built.loaded.videos.map(async (video) => {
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
        theme: relative(declared.theme),
        singleVideo: built.loaded.root === "video",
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
  root: LoadedRepository["root"];
  /** The `language` of the repository's `aula.json`. */
  language: NarrationLanguage;
  title: string;
  description: LoadedRepository["description"];
  playlists: LoadedRepository["playlists"];
  projects: LocalVideo[];
  bundle: RepositoryBundle;
}

/** The videos of the entry module of `repository`, with their chapters: for
 * `aula build` and `aula mix`. Left with the diagnostics of a repository that does not load, and the
 * `chapter-static-import` errors (ADR 16). */
export async function resolveRepositoryProjects(
  capabilities: Capabilities<
    | AssetsCapability
    | BundleCapability
    | FsCapability
    | LogCapability
    | RepositoryModulesCapability
    | RunStorageCapability
    | SiteCapability
    | TypeCheckCapability
  >,
  command: RepositoryCommand,
  repository: string,
): Promise<Either<Diagnostic[], ResolvedRepository>> {
  // The site lists each video with the first paragraph of its first chapter, so it loads the
  // chapters of each listed video. It draws nothing: the check did. A chapter that loads
  // with the entry stops the site (ADR 16). This load checks nothing: the rules are empty.
  const resolved = await withRepository(
    capabilities,
    repository,
    repository,
    { rules: false, folderLabel: repository, command },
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
  const { declared, bundle, loaded, projects } = resolved.right;
  const { root: kind, title, description, playlists } = loaded;
  return {
    _tag: "Right",
    right: {
      root: kind,
      language: declared.language,
      title,
      description,
      playlists,
      projects,
      bundle,
    },
  };
}

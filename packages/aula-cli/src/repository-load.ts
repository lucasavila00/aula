// Load the videos of a project. The native code opens it and checks its types (`Project`), one time in a run. Every command
// loads the videos through `withRepository`.
//
// The host names each file from the working directory; the stack frames have their places in the files. The
// engine's `run-videos` picks the videos of the run.

import path from "node:path";

import type { LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import { type LazyVideo, type NarrationLanguage, repositoryFindings, rulesOf } from "@beff/aula";

import {
  partFindings,
  repositoryFacts,
  loadBuiltVideos,
  type LoadedRepository,
  loadProject,
  type LocalVideo,
} from "aula-project";
import type { SiteCapability, FsCapability } from "aula-project/program";
import type { DeclaredRepository } from "aula-engine/site";
import {
  definedAt,
  type Diagnostic,
  type Either,
  fault,
  getEngineMemoized,
  Lazy,
  Problems,
  type Host,
  planned,
  type AssetsCapability,
  type RunStorageCapability,
  type SceneFile,
  type StackFrame,
} from "aula-engine";

import type { CommandProjectCapability, ProjectCapability } from "./capabilities.ts";

import { projectHost } from "./video.ts";

/** The commands that load the videos of a repository. */
export type RepositoryCommand = "check" | "timeline" | "preview" | "export" | "build" | "mix";

/** Opens the project in the folder `folder` for `command`: what its `aula.json` declares, or why the command cannot run. */
export function openProject(
  capabilities: Capabilities<LogCapability | CommandProjectCapability>,
  folder: string,
  command: RepositoryCommand,
): Either<Diagnostic[], DeclaredRepository> {
  capabilities.log.progress?.("loading the repository");
  const opened = capabilities.commandProject.open(folder, command);
  // `aula mix` checks no types: `aula build` did.
  if (opened._tag === "Right" && command !== "mix") capabilities.log.progress?.("checking the types");
  return opened;
}

/** What the videos of a repository load as: the options of a run that change the resolved videos. */
export interface RepositoryLoadOptions {
  /** Keep the `rules` of each theme (`aula check`, `preview`, `export`, `timeline`); false for
   * `aula build`, which checks nothing. */
  rules: boolean;
  /** The command of the run on the repository: the engine's `run-videos` picks its videos. */
  command: RepositoryCommand;
  /** The `--video <id>` of the run: one video of a playlist. */
  only?: string | null | undefined;
  /** True when the command needs one video. */
  one?: boolean | null | undefined;
  /** True for `aula build --prebuilt`: a prebuilt voice that this computer cannot speak is an error. */
  prebuilt?: boolean | null | undefined;
}

/** The videos of a repository as every command loads them. */
export interface BuiltRepository {
  /** The working directory: the host names files from it. */
  repository: string;
  declared: DeclaredRepository;
  loaded: LoadedRepository;
  /** The ids of the videos of the run that loaded the repository (`run-videos`), in order. */
  ids: readonly string[];
  /** The place of the `AulaVideo` call of each listed video, by id. */
  places: ReadonlyMap<string, StackFrame>;
  /** The video of the run `id` with its chapters (`loadProject`): a keyed lazy (ADR 17), so a video's
   * chapters load once, and only when a step needs them. Left with its diagnostics when it does not
   * load. Throws the errors of its chapter modules. */
  project(id: string): Promise<Either<Diagnostic[], LocalVideo>>;
  host: Host;
  /** What another isolate loads the same videos from. */
  copy: RepositoryCopy;
}

/** The videos of an open repository as data, for another isolate (`loadCopy`). */
export interface RepositoryCopy {
  declared: DeclaredRepository;
  /** Whether each theme keeps its `rules`. */
  rules: boolean;
}

/** The host of the open project `declared`. */
const hostOf = (
  capabilities: Capabilities<FsCapability | ProjectCapability | RunStorageCapability>,
  { folder }: DeclaredRepository,
): Host => projectHost(capabilities, (file) => capabilities.fs.existsSync(path.resolve(folder, file)));

/** The videos of `copy`, in another isolate than the one that opened the repository, with their host. The first isolate
 * reported each error of this load. */
export async function loadCopy(
  capabilities: Capabilities<AssetsCapability | FsCapability | ProjectCapability | RunStorageCapability>,
  copy: RepositoryCopy,
): Promise<{ videos: readonly LazyVideo[]; host: Host }> {
  const host = hostOf(capabilities, copy.declared);
  const loaded = await loadBuiltVideos(capabilities, copy.declared, host, capabilities.project.load, copy.rules);
  if (loaded._tag === "Left") throw new Problems(loaded.left);
  return { videos: loaded.right.videos, host };
}

/** Runs `task` on the videos of the open project `declared` and their host, with its files named from `repository` (the
 * working directory). Gives Left with the errors of the videos. */
export async function withRepository<T>(
  capabilities: Capabilities<
    | AssetsCapability
    | CommandProjectCapability
    | FsCapability
    | LogCapability
    | ProjectCapability
    | RunStorageCapability
    | SiteCapability
  >,
  repository: string,
  declared: DeclaredRepository,
  options: RepositoryLoadOptions,
  task: (built: BuiltRepository) => Promise<Either<Diagnostic[], T>>,
): Promise<Either<Diagnostic[], T>> {
  const engine = await getEngineMemoized(capabilities);
  const host = hostOf(capabilities, declared);
  capabilities.log.progress?.("loading the videos");
  const loaded = await loadBuiltVideos(capabilities, declared, host, capabilities.project.load, options.rules);
  if (loaded._tag === "Left") {
    // No video is known: the check of the types leaves out nothing.
    capabilities.commandProject.use({ used: [], unused: [] });
    return loaded;
  }
  const ids = planned(capabilities, () =>
    engine.engine.runVideos(
      {
        command: options.command,
        entry: declared.entryName,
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
  const places = new Map(loaded.right.videos.map((video) => [video.id, definedAt(video, host)]));
  const files = { used: new Set<string>(), unused: new Set<string>() };
  for (const [id, { file }] of places) files[ids.includes(id) ? "used" : "unused"].add(file);
  capabilities.commandProject.use({ used: [...files.used], unused: [...files.unused] });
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
    declared,
    loaded: loaded.right,
    ids,
    places,
    project,
    host,
    copy: {
      declared,
      rules: options.rules,
    },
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

/** The lazy parts of the listed videos `ids` of an open repository, by id (ADR 16): the `chapter-static-import` errors
 * (`partFindings`), and the thumbnail, drawn here (ADR 10), with the errors of its module and of its
 * drawing. It loads the chapters of `ids` only. */
export async function repositoryPartsOf(
  capabilities: Capabilities<AssetsCapability | LogCapability | CommandProjectCapability | RunStorageCapability>,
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
  const modules = await Promise.all(
    projects.map(async (project) => ({ project, module: await project.thumbnailModule() })),
  );
  // After the load of the thumbnails: a thumbnail can import a chapter.
  const partFindingsOf = await partFindings(capabilities, capabilities.commandProject.graph(), projects);
  return new Map(
    modules.map(({ project, module }, at): [string, CheckedParts] => {
      const drawn = module._tag === "Left" ? null : project.thumbnail(module.right);
      capabilities.log.working?.(`drew ${String(at + 1)}/${String(modules.length)} thumbnails`);
      const findings = engine.engine.partFindings(
        partFindingsOf.get(project.id) ?? [],
        module._tag === "Left" ? module.left : [],
        drawn?._tag === "Left" ? drawn.left : [],
        built.declared.treeRoot,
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
 * videos, whose chapters are already loaded: another video gives its module and no chapter, and no finding is in a file
 * that only another video loads. */
export async function repositoryRuleFindings(
  capabilities: Capabilities<AssetsCapability | FsCapability | CommandProjectCapability | RunStorageCapability>,
  built: BuiltRepository,
  ids: readonly string[],
): Promise<Diagnostic[]> {
  const { declared } = built;
  const all = built.loaded.videos.every((video) => ids.includes(video.id));
  /** The files of the checked videos, when they are not all the videos. */
  let checked: Set<string> | null | undefined;
  const findings = await repositoryFindings(rulesOf(built.loaded.videos), declared.language, async () => {
    const videos = await Promise.all(
      built.loaded.videos.map(async (video) => {
        const project = ids.includes(video.id) ? await built.project(video.id) : null;
        if (project?._tag === "Right") {
          const { id, file, place, chapterPlaces } = project.right;
          return { id, file, place, chapterPlaces, checked: true };
        }
        const at = built.places.get(video.id) ?? fault(`no place of the video ${video.id}`);
        return {
          id: video.id,
          file: at.file,
          place: { file: at.file, line: at.line, col: at.col },
          chapterPlaces: [],
          checked: false,
        };
      }),
    );
    const facts = await repositoryFacts(
      capabilities,
      capabilities.commandProject.graph(),
      videos,
      {
        entry: declared.entryPath,
        theme: declared.themePath,
        singleVideo: built.loaded.root === "video",
        root: path.posix.relative(declared.treeRoot, declared.folder),
        treeRoot: declared.treeRoot,
        cwd: path.resolve(built.repository),
      },
      all ? await repositoryFiles(capabilities, declared.folder) : null,
    );
    if (!all) checked = new Set(facts.files.map((file) => file.place.file));
    return facts;
  });
  return findings.filter(({ location }) => location == null || checked == null || checked.has(location.file));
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
}

/** The videos of the open project `declared`, with their chapters and their files named from `repository` (the working
 * directory): for `aula build` and `aula mix`. Left with the diagnostics of videos that do not load, and the
 * `chapter-static-import` errors (ADR 16). */
export async function resolveRepositoryProjects(
  capabilities: Capabilities<
    | AssetsCapability
    | FsCapability
    | LogCapability
    | CommandProjectCapability
    | ProjectCapability
    | RunStorageCapability
    | SiteCapability
  >,
  command: RepositoryCommand,
  repository: string,
  declared: DeclaredRepository,
): Promise<Either<Diagnostic[], ResolvedRepository>> {
  // The site lists each video with the first paragraph of its first chapter, so it loads the
  // chapters of each listed video. It draws nothing: the check did. A chapter that loads
  // with the entry stops the site (ADR 16). This load checks nothing: the rules are empty.
  const resolved = await withRepository(
    capabilities,
    repository,
    declared,
    { rules: false, command },
    async (built): Promise<Either<Diagnostic[], BuiltRepository & { projects: LocalVideo[] }>> => {
      const loaded = await Promise.all(built.ids.map((id) => built.project(id)));
      const failed = loaded.flatMap((project) => (project._tag === "Left" ? project.left : []));
      if (failed.length > 0) return { _tag: "Left", left: failed };
      const projects = loaded.flatMap((project) => (project._tag === "Right" ? [project.right] : []));
      const problems = [
        ...(await partFindings(capabilities, capabilities.commandProject.graph(), projects)).values(),
      ].flat();
      if (problems.length > 0) return { _tag: "Left", left: problems };
      return { _tag: "Right", right: { ...built, projects } };
    },
  );
  if (resolved._tag === "Left") return resolved;
  const { loaded, projects } = resolved.right;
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
    },
  };
}

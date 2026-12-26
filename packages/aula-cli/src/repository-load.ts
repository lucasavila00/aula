// Load the videos of a project. The native code opens it and checks its types (`Project`), one time in a run. The commands
// that are in JavaScript load the videos through `withRepository`.
//
// The host names each file from the working directory; the stack frames have their places in the files.

import path from "node:path";

import type { LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import type { LazyVideo, NarrationLanguage } from "@beff/aula";

import { loadBuiltVideos, type LoadedRepository, loadProject, type LocalVideo } from "aula-project";
import type { FsCapability } from "aula-project/program";
import type { DeclaredRepository } from "aula-engine/site";
import {
  definedAt,
  type Diagnostic,
  type Either,
  fault,
  Lazy,
  type Host,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";

import type { ChecksCapability, CommandProjectCapability, ProjectCapability } from "./capabilities.ts";

import { projectHost } from "./video.ts";

/** The commands that load the videos of a repository. */
export type RepositoryCommand = "preview" | "export" | "build" | "mix";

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
  /** Keep the `rules` of each theme (`aula preview` and `aula export`); false for
   * `aula build`, which checks nothing. */
  rules: boolean;
  /** The command of the run on the repository: `Checks.runVideos` picks its videos. */
  command: RepositoryCommand;
  /** The `--video <id>` of the run: one video of a playlist. */
  only?: string | null | undefined;
  /** True when the command needs one video. */
  one?: boolean | null | undefined;
}

/** The videos of a repository as every command loads them. */
export interface BuiltRepository {
  /** The working directory: the host names files from it. */
  repository: string;
  declared: DeclaredRepository;
  loaded: LoadedRepository;
  /** The ids of the videos of the run that loaded the repository (`Checks.runVideos`), in order. */
  ids: readonly string[];
  /** The video of the run `id` with its chapters (`loadProject`): a keyed lazy (ADR 17), so a video's
   * chapters load once, and only when a step needs them. Left with its diagnostics when it does not
   * load. Throws the errors of its chapter modules. */
  project(id: string): Promise<Either<Diagnostic[], LocalVideo>>;
  host: Host;
}

/** The host of the open project `declared`. */
const hostOf = (
  capabilities: Capabilities<FsCapability | ProjectCapability | RunStorageCapability>,
  { folder }: DeclaredRepository,
): Host => projectHost(capabilities, (file) => capabilities.fs.existsSync(path.resolve(folder, file)));

/** The videos of the open project with the rules of their themes, or why they do not load, and their host. */
export async function loadOpenProject(
  capabilities: Capabilities<
    AssetsCapability | CommandProjectCapability | FsCapability | ProjectCapability | RunStorageCapability
  >,
): Promise<{ loaded: Either<Diagnostic[], LoadedRepository>; host: Host }> {
  const declared = capabilities.commandProject.declared();
  const host = hostOf(capabilities, declared);
  return { loaded: await loadBuiltVideos(capabilities, declared, host, capabilities.project.load, true), host };
}

/** Runs `task` on the videos of the open project `declared` and their host, with its files named from `repository` (the
 * working directory). Gives Left with the errors of the videos. */
export async function withRepository<T>(
  capabilities: Capabilities<
    | AssetsCapability
    | ChecksCapability
    | CommandProjectCapability
    | FsCapability
    | LogCapability
    | ProjectCapability
    | RunStorageCapability
  >,
  repository: string,
  declared: DeclaredRepository,
  options: RepositoryLoadOptions,
  task: (built: BuiltRepository) => Promise<Either<Diagnostic[], T>>,
): Promise<Either<Diagnostic[], T>> {
  const host = hostOf(capabilities, declared);
  capabilities.log.progress?.("loading the videos");
  const loaded = await loadBuiltVideos(capabilities, declared, host, capabilities.project.load, options.rules);
  if (loaded._tag === "Left") {
    // No video is known: the check of the types leaves out nothing.
    capabilities.commandProject.use({ used: [], unused: [] });
    return loaded;
  }
  const picked = capabilities.checks.runVideos(
    {
      command: options.command,
      entry: declared.entryName,
      playlist: loaded.right.root !== "video",
      only: options.only,
      one: options.one ?? false,
    },
    loaded.right.videos.map((video) => video.id),
  );
  if (picked._tag === "Left") return { _tag: "Left", left: [picked.left] };
  const ids = picked.right;
  const listed = ids.map(
    (id) => loaded.right.videos.find((video) => video.id === id) ?? fault(`no listed video ${id}`),
  );
  const files = { used: new Set<string>(), unused: new Set<string>() };
  for (const video of loaded.right.videos) {
    files[ids.includes(video.id) ? "used" : "unused"].add(definedAt(video, host).file);
  }
  capabilities.commandProject.use({ used: [...files.used], unused: [...files.unused] });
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
    project,
    host,
  });
}

/** The one video of a run of an open repository, as `Checks.runVideos` picked it when the
 * repository loaded (`BuiltRepository.ids`). Its chapters are not loaded. */
export function selectVideo(built: Pick<BuiltRepository, "loaded" | "ids">): LazyVideo {
  const first = built.ids[0];
  if (built.ids.length !== 1 || first == null) throw new Error("aula: the engine picked no one video");
  const found = built.loaded.videos.find((video) => video.id === first);
  if (found == null) throw new Error(`aula: no listed video ${first}`);
  return found;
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
    | ChecksCapability
    | FsCapability
    | LogCapability
    | CommandProjectCapability
    | ProjectCapability
    | RunStorageCapability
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
      const placed = projects.map(({ id, place, chapterPlaces }) => ({ id, place, chapters: chapterPlaces }));
      const problems = capabilities.commandProject.staticChapters(placed).flat();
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

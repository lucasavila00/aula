// aula-project: repositories, playlists, the bundler, the video load, the worker pool, the build
// loop and its schedule. `./program` has the parts that only the command uses: the host over the disk and the video load.
export { BROWSERS, BROWSER_TARGETS } from "./browsers.ts";
export {
  PROVIDED_IMPORTS,
  SOURCE_PREFIX,
  bundle,
  bundleRepository,
  inFolder,
  outsideProblem,
  noAulaJson,
  resolvePackage,
  siteCode,
} from "./bundle.ts";
export type {
  Bundle,
  BundledRepository,
  BundleOutput,
  ImportMap,
  RepositoryTree,
  Tree,
  RepositoryBundle,
} from "./bundle.ts";
export type { EsbuildCapability } from "./bundler.ts";
export { partFindings, repositoryFacts } from "./parts.ts";
export { slideTextFrame, slideTextScene } from "./slide-text.ts";
export { thumbnailModule, thumbnailScene } from "./thumbnail.ts";
export type { DrawnThumbnail } from "./thumbnail.ts";
export { Parsers } from "./parsers.ts";
export { PoolFailure, browserSize, createPool, phononWorkers, serveTasks, transferables } from "./pool.ts";
export type { ParentMessage, Pool, RunOptions, TaskRef, WorkerMessage } from "./pool.ts";
export { readyEnd, readyParts, soundParts } from "./ready.ts";
export type { ReadyChapter, Span } from "./ready.ts";
export { NOT_LISTED_CODE } from "./video-types.ts";
export { localVideos, videoBuild } from "./videos.ts";
export type { ListedRepository } from "./videos.ts";
export { fileReader, openBundle } from "./built-repository.ts";
export type {
  ListedBundle,
  ModulesCapability,
  SiteBundles,
  StageCapability,
  RepositoryCapability,
  RepositoryFiles,
} from "./built-repository.ts";
export {
  declaredEntryTree,
  entryVideos,
  firstParagraph,
  loadBuiltVideos,
  loadedVideo,
  loadProject,
  paragraphsOf,
  REPOSITORY_ENTRY,
  bundledRepositoryHost,
} from "./loaded-repository.ts";
export type { DeclaredModules, LoadedRepository, LoadFile, LocalVideo } from "./loaded-repository.ts";
export type {
  BuildLike,
  BuildState,
  BuildWatcher,
  BuiltChapter,
  Cue,
  Pauses,
  Place,
  PlayedCaption,
  PlayedVideo,
  PlayerTheme,
  HeardPiece,
  TimelineChapter,
  Tuning,
  VoiceCapability,
  VoiceLike,
} from "./video-types.ts";

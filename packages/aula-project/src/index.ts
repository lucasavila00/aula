// aula-project: roots, workspace, series, the bundler, the video load, the worker pool, the build
// loop and its schedule. `./node` has the parts that need Node: the host, the video load and the
// source lines.
export { BROWSERS, BROWSER_TARGETS } from "./browsers.ts";
export {
  PROVIDED_IMPORTS,
  SOURCE_PREFIX,
  bundle,
  bundleWorkspace,
  linkBundle,
  noAulaJson,
  resolvePackage,
} from "./bundle.ts";
export type { Bundle, Bundler, BundleOutput, ImportMap, Tree, WorkspaceBundle } from "./bundle.ts";
export { partFindings } from "./parts.ts";
export { thumbnailModule, thumbnailScene } from "./thumbnail.ts";
export { Parsers } from "./parsers.ts";
export type { PageData } from "./parsers.ts";
export {
  PoolFailure,
  WORKER_MEMORY,
  attempt,
  browserSize,
  createPool,
  importModule,
  phononWorkers,
  physicalCores,
  poolSize,
  serveTasks,
  taskRef,
  transferables,
} from "./pool.ts";
export type {
  ParentMessage,
  Pool,
  RunOptions,
  TaskRef,
  TaskRequest,
  Transport,
  WorkerListener,
  WorkerMessage,
} from "./pool.ts";
export { readyEnd, readyParts } from "./ready.ts";
export type { ReadyChapter, Span } from "./ready.ts";
export { DroppedCue, NOT_LISTED_CODE, localVideos, videoBuild } from "./videos.ts";
export type { ListedWorkspace } from "./videos.ts";
export { fileReader, wordsReady } from "./built-workspace.ts";
export type { ModulesCapability, StageCapability, WorkspaceCapability, WorkspaceFiles } from "./built-workspace.ts";
export {
  declaredEntryTree,
  entryVideos,
  firstParagraph,
  listedProjects,
  listedVideo,
  loadBuiltVideos,
  loadedVideo,
  loadProject,
  loadVideos,
  ROOT_ENTRY,
  siteListing,
  workspaceHost,
} from "./workspace.ts";
export type { LoadedWorkspace, LoadFile, LocalVideo } from "./workspace.ts";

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
export type { Bundle, Bundler, BundleFile, BundleOutput, ImportMap, Tree, WorkspaceBundle } from "./bundle.ts";
export { partFindings } from "./parts.ts";
export { thumbnailModule, thumbnailScene } from "./thumbnail.ts";
export { Parsers } from "./parsers.ts";
export type { Hosts } from "./parsers.ts";
export {
  PoolFailure,
  attempt,
  createPool,
  importModule,
  poolSize,
  serveTasks,
  taskGroup,
  taskRef,
  transferables,
} from "./pool.ts";
export type {
  ParentMessage,
  Pool,
  PoolCapability,
  RunOptions,
  TaskRef,
  TaskRequest,
  Transport,
  WorkerListener,
  WorkerMessage,
} from "./pool.ts";
export { readyEnd, readyParts } from "./ready.ts";
export type { ReadyChapter, Span } from "./ready.ts";
export { DroppedCue, MEASURES, NOT_LISTED_CODE, localVideos } from "./videos.ts";
export type { ListedWorkspace, NowCapability, WorkspaceCapability } from "./videos.ts";
export {
  declaredEntryTree,
  draftSkipMessage,
  entryVideos,
  firstParagraph,
  listedProjects,
  listedVideo,
  loadBuiltVideos,
  loadedVideo,
  loadProject,
  loadVideos,
  oneVideo,
  ROOT_ENTRY,
  siteListing,
  workspaceHost,
} from "./workspace.ts";
export type { LoadedWorkspace, LocalVideo, ModulesLike } from "./workspace.ts";

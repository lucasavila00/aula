// aula-project: repositories, playlists, the bundler and the video load. `./program` has the parts that only the command uses: the host over the disk and the video load.
export { PROVIDED, SOURCE_PREFIX, bundleRepository, noAulaJson } from "./bundle.ts";
export type { Bundle, BundleCapability, ImportMap, RepositoryEntry } from "./bundle.ts";
export { partFindings, repositoryFacts } from "./parts.ts";
export { slideTextFrame, slideTextScene } from "./slide-text.ts";
export { thumbnailModule, thumbnailScene } from "./thumbnail.ts";
export { Parsers } from "./parsers.ts";
export {
  declaredEntry,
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

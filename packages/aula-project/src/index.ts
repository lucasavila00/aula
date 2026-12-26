// aula-project: repositories, playlists and the video load. `./program` has the parts that only the command uses: the host over the disk and the video load.
export { noAulaJson } from "./entry.ts";
export type { RepositoryEntry } from "./entry.ts";
export { partFindings, repositoryFacts } from "./parts.ts";
export { slideTextSeconds, slideTextScene } from "./slide-text.ts";
export { drawingScene, STDIN } from "./drawing.ts";
export { thumbnailModule, thumbnailScene } from "./thumbnail.ts";
export {
  declaredEntry,
  drawingEntry,
  entryVideos,
  firstParagraph,
  loadBuiltVideos,
  loadedVideo,
  loadProject,
  paragraphsOf,
  REPOSITORY_ENTRY,
} from "./loaded-repository.ts";
export type { LoadedRepository, LoadEntry, LocalVideo, StdinCode } from "./loaded-repository.ts";

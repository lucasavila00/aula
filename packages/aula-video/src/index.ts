// aula-video: the operations on one video. Each takes the project, a `Host` (how to read stack
// frames and name files) and its arguments, and returns data or throws Problems: the timeline,
// check, notes, preview, export, stills and frames. It prints nothing and reads no file.
export { chapterIndex, chapterIndexes, header, openCount, paragraphCue, texts } from "./chapters.ts";
export { checkTimed, clock, narrationAt } from "./check.ts";
export type { Checked } from "./check.ts";
export { exportAudio, exportCheck } from "./export.ts";
export { bundleFrames, plainFrames, sourceMaps, type SourceMaps } from "./frames.ts";
export {
  chapterTargets,
  pictureGroups,
  picturePages,
  pictureStills,
  previewJobs,
  previewTargets,
  targetChapters,
} from "./preview.ts";
export type { PicturePage, TileGroup } from "./preview.ts";
export { paragraphStillFrame, paragraphStillFrames, paragraphWindow, stillsOf } from "./stills.ts";
export { checkModel, videoTimeline } from "./video-timeline.ts";
export type { VideoTimeline } from "./video-timeline.ts";

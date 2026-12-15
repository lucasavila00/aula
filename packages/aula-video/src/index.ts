// aula-video: the operations on one video. Each takes the project, a `Host` (how to read stack
// frames and name files) and its arguments, and returns data or throws Problems: the timeline,
// check, notes, preview, export, stills and frames. It prints nothing and reads no file.
export { chapterIndex, header, openCount, paragraphCue, texts } from "./chapters.ts";
export { chapterIndexes, checkTimed, clock, narrationAt } from "./check.ts";
export type { Checked } from "./check.ts";
export { clipPlan, exportAudio, exportCheck, overlayPlan, scriptSubtitles } from "./export.ts";
export type { Overlay } from "./export.ts";
export { bundleFrames, original, registerSourceMap } from "./frames.ts";
export { noteLine, notesLine } from "./notes.ts";
export {
  chapterTargets,
  pictureGroups,
  picturePages,
  pictureStills,
  POSTER,
  posterChapter,
  posterFrame,
  previewJobs,
  targetChapters,
} from "./preview.ts";
export type { PicturePage, TileGroup } from "./preview.ts";
export { paragraphStillFrame, paragraphStillFrames, paragraphWindow, stillsOf } from "./stills.ts";
export {
  checkModel,
  countLine,
  findingsOf,
  formatDuration,
  formatTimeline,
  notesOf,
  timelineJson,
  warningsAsErrors,
} from "./timeline-text.ts";
export { videoTimeline } from "./video-timeline.ts";
export type { VideoTimeline } from "./video-timeline.ts";

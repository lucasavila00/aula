// aula-video: the operations on one video. Each takes the project, a `Host` (how to read stack
// frames and name files) and its arguments, and returns data or throws Problems: the timeline,
// check, notes, export and frames. It prints nothing and reads no file.
export { targetChapters, texts } from "./chapters.ts";
export { chapterWork, inChapterOrder } from "./chapter-work.ts";
export type { ChapterDraw, ChapterWork, DrawKeeps } from "./chapter-work.ts";
export { checkTimed, checkedChapter, clockPredicted, narrationAt, NO_FINDINGS, orderCheck } from "./check.ts";
export type { Checked } from "./check.ts";
export { exportAudio } from "./export.ts";
export { bundleFrames, getSourceMapsMemoized, plainFrames, type SourceMaps } from "./frames.ts";
export { checkModel, checkVideo, videoTimeline } from "./video-timeline.ts";
export type {
  DrawnChapter,
  SnapshotChapterData,
  SnapshotVideoData,
  VideoCheck,
  VideoTimeline,
} from "./video-timeline.ts";

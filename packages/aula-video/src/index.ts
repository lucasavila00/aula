// aula-video: the operations on one video. Each takes the project, a `Host` (how to read stack
// frames and name files) and its arguments, and returns data or throws Problems: the timeline,
// check, notes, export and frames. It prints nothing and reads no file.
export { targetChapters, texts } from "./chapters.ts";
export { checkTimed, checkedChapter, clock, clockPredicted, narrationAt, NO_FINDINGS, orderCheck } from "./check.ts";
export type { Checked } from "./check.ts";
export { exportAudio } from "./export.ts";
export { bundleFrames, getSourceMapsMemoized, plainFrames, type SourceMaps } from "./frames.ts";
export { checkModel, checkModelSnapshot, videoTimeline } from "./video-timeline.ts";
export { chapterReadings } from "./readings.ts";
export type { SnapshotChapterData, SnapshotCheck, SnapshotVideoData, VideoTimeline } from "./video-timeline.ts";

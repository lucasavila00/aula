// aula-video: the operations on one video. Each takes the project, a `Host` (how to read stack
// frames and name files) and its arguments, and returns data or throws Problems: the timeline,
// check, notes, export and frames. It prints nothing and reads no file.
export { header, openCount, targetChapters, texts } from "./chapters.ts";
export { checkTimed, clock, narrationAt } from "./check.ts";
export type { Checked } from "./check.ts";
export { exportAudio, exportCheck } from "./export.ts";
export { bundleFrames, getSourceMapsMemoized, plainFrames, type SourceMaps } from "./frames.ts";
export { checkModel, videoTimeline } from "./video-timeline.ts";
export type { VideoTimeline } from "./video-timeline.ts";

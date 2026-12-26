// aula-video: the operations on one video. Each takes the project, a `Host` (how to read stack
// frames and name files) and its arguments, and returns data or throws Problems: the timeline,
// check, notes, export and frames. It prints nothing and reads no file.
export { targetChapters, texts } from "./chapters.ts";
export { chapterStep } from "./chapter-work.ts";
export type { ChapterDraw } from "./chapter-work.ts";
export { checkChapters, checkedChapter, NO_TEXT } from "./check.ts";
export type { Checked, ChapterWork, Checks, ChecksCapability, Working } from "./check.ts";
export { exportAudio } from "./export.ts";
export { checkModel, checkVideo, videoTimeline } from "./video-timeline.ts";
export type { SnapshotVideoData, VideoCheck, VideoTimeline } from "./video-timeline.ts";

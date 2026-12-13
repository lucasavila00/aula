// @beff/aula-video: the project operations of aula. Each takes the project, a `Host` (how to
// read stack frames and name files) and its arguments, and returns data or throws Problems. It
// prints nothing and reads no file: the callers print, and `./node` has the parts that need Node.

export * from "./chapters.ts";
export * from "./check.ts";
export * from "./diagnostics.ts";
export * from "./export.ts";
export * from "./frames.ts";
export * from "./notes.ts";
export * from "./preview.ts";
export * from "./ready.ts";
export * from "./timeline-text.ts";
export * from "./stills.ts";
export * from "./video-timeline.ts";
export * from "./video-types.ts";
export * from "./videos.ts";
export * from "./workspace.ts";
export * from "./music.ts";
export * from "./voice.ts";
export * from "./site.ts";
export * from "./views.ts";
export * from "./ui-catalog/index.ts";
export * from "./markdown.ts";
export * from "./slides.ts";
export { error, isError } from "@beff/aula-core/run";
export type { Diagnostic } from "@beff/aula-core/text";
export type { CaptionText, Subtitle } from "@beff/aula-narration";

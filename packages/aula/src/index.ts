// `@beff/aula`: a chapter module imports `m` (the Manim-style API, ./manim.ts), `defineChapter`
// and the rows; a project module imports `defineProject`:
//
//   import { m, defineChapter, paragraph, say, show } from "@beff/aula";
//   import { defineProject } from "@beff/aula";
//
// readChapter and renderChapter run a chapter, as the CLI and the web app do.
export * as m from "./manim.ts";
export { defineChapter, defineProject, isProjectDefinition, paragraph, say, show, tagText } from "./engine.ts";
export { readChapter, renderChapter } from "./run.ts";
// The standard library: the default card and the docked heading. A project replaces them.
export * as std from "./std.ts";
export type {
  Card,
  ChapterDefinition,
  ChapterFields,
  ChapterRun,
  CheckedChapter,
  CheckedParagraph,
  Check,
  Finding,
  Heading,
  NarratorName,
  Notes,
  OpenMove,
  ProjectDefinition,
  ProjectFields,
  Instant,
  Row,
  Screen,
  Shown,
} from "./engine.ts";
export type { ChapterResult, Host, ReadOptions, RenderOptions, StackFrame } from "./run.ts";

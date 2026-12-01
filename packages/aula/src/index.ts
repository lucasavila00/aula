// `@beff/aula`: a chapter module imports `m` (the Manim-style API, ./manim.ts), `defineChapter`
// and the rows; a project module imports `defineProject`:
//
//   import { m, defineChapter, paragraph, say, show } from "@beff/aula";
//   import { defineProject } from "@beff/aula";
//
// readChapter and renderChapter run a chapter, as the CLI and the web app do.
// renderScene runs a Manim construct, with no narration.
export * as m from "./manim.ts";
export { defineChapter, defineProject, isProjectDefinition, paragraph, say, show, tagText } from "./engine.ts";
export { readChapter, renderChapter, renderScene } from "./run.ts";
export type {
  ChapterDefinition,
  ChapterFields,
  ChapterRun,
  CheckedChapter,
  CheckedParagraph,
  Check,
  Finding,
  Notes,
  OpenMove,
  Leaf,
  SceneRun,
  ProjectDefinition,
  ProjectFields,
  Instant,
  Row,
  Screen,
  Shown,
} from "./engine.ts";
export type { ChapterResult, Host, ReadOptions, RenderOptions, StackFrame } from "./run.ts";

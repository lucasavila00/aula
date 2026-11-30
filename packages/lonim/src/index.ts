// `@beff/lonim`: a chapter module imports `m` (the Manim-style API, ./manim.ts), `defineChapter`
// and the rows; a project module imports `defineProject`:
//
//   import { m, defineChapter, paragraph, say, show } from "@beff/lonim";
//   import { defineProject } from "@beff/lonim";
//
// The other exports are for the runner (readChapter, renderChapter, renderTitle) and its types.
export * as m from "./manim.ts";
export {
  defineChapter,
  defineProject,
  isChapterDefinition,
  isProjectDefinition,
  paragraph,
  readChapter,
  renderChapter,
  renderTitle,
  say,
  show,
} from "./engine.ts";
export type {
  ChapterDefinition,
  ChapterFields,
  ChapterRead,
  ChapterRun,
  CheckedChapter,
  CheckedParagraph,
  Check,
  Finding,
  ProjectDefinition,
  ProjectFields,
  ReadOptions,
  RenderOptions,
  Row,
  TitleOptions,
} from "./engine.ts";

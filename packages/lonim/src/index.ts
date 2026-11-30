// `@beff/lonim`: a chapter module imports `m` (the Manim-style API, ./manim.ts) and
// `defineChapter`; a project module imports `defineProject`:
//
//   import { m, defineChapter } from "@beff/lonim";
//   import { defineProject } from "@beff/lonim";
//
// The other exports are for the runner (runChapter, runTitle) and its types.
export * as m from "./manim.ts";
export {
  defineChapter,
  defineProject,
  isChapterDefinition,
  isProjectDefinition,
  runChapter,
  runTitle,
} from "./engine.ts";
export type {
  Chapter,
  ChapterDefinition,
  ChapterFields,
  ChapterRun,
  Pass,
  ProjectDefinition,
  ProjectFields,
  TitlePass,
} from "./engine.ts";

// `@beff/aula`: a chapter module imports `m` (the Manim-style API), `defineChapter`
// and the rows; a project module imports `defineProject`:
//
//   import { m, defineChapter, paragraph, say, show } from "@beff/aula";
//   import { defineProject } from "@beff/aula";
//
// Chapter checks and renders are `@beff/aula/check` (`checkChapter`, `readChapter`, …).
export {
  m,
  defineChapter,
  defineProject,
  embed,
  isProjectDefinition,
  paragraph,
  pronounce,
  say,
  show,
  tagText,
} from "@beff/aula-core";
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
  Notes,
  OpenMove,
  Leaf,
  Pronounce,
  Reading,
  SceneRun,
  Untimed,
  ProjectDefinition,
  ProjectFields,
  Instant,
  EmbedOptions,
  Row,
  SayRow,
  Screen,
  Shown,
  Lexicon,
} from "@beff/aula-core";

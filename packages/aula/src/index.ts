// `@beff/aula`: the published authoring API. A chapter module imports `m`, `defineChapter`
// and the rows; a project module imports `defineProject`:
//
//   import { m, defineChapter, paragraph, say, show } from "@beff/aula";
//   import { defineProject } from "@beff/aula";
//
// Checks and renders are the `aula` command (`aula check`, `aula preview`, …), not this package.
// Kit Vitest uses `@beff/aula/vitest` as a setup file (it awaits `loadEngine`). `loadEngine`
// stays exported for a custom setup. Other engine helpers (`checkChapter`, `Host`, `./text`,
// `./errors`, `./run`) live in private `@beff/aula-core` only.
export { m, defineChapter, defineProject, embed, loadEngine, paragraph, pronounce, say, show } from "@beff/aula-core";
export type {
  Card,
  ChapterDefinition,
  ChapterFields,
  CheckedChapter,
  CheckedParagraph,
  Check,
  Finding,
  Heading,
  CameraMode,
  Notes,
  ParagraphOptions,
  OpenMove,
  Pronounce,
  Reading,
  ProjectDefinition,
  ProjectFields,
  ProjectFieldsOf,
  ProjectFont,
  Music,
  EmbedOptions,
  Row,
  SayRow,
  Shown,
  Lexicon,
  Theme,
} from "@beff/aula-core";

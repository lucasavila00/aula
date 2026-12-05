// `@beff/aula`: the published authoring API. A chapter module imports `m`, `defineChapter`
// and the rows; a project module imports `defineProject`:
//
//   import { m, defineChapter, paragraph, say, show } from "@beff/aula";
//   import { defineProject } from "@beff/aula";
//
// Checks and renders are the `aula` command (`aula check`, `aula preview`, …), not this package.
// Engine helpers (`checkChapter`, `Host`, `./text`, `./errors`, `./run`) live in private
// `@beff/aula-core` only.
export {
  m,
  defineChapter,
  defineProject,
  embed,
  paragraph,
  pronounce,
  say,
  show,
} from "@beff/aula-core";
export type {
  Card,
  ChapterDefinition,
  ChapterFields,
  CheckedParagraph,
  Check,
  Finding,
  Heading,
  Notes,
  OpenMove,
  Pronounce,
  Reading,
  ProjectDefinition,
  ProjectFields,
  EmbedOptions,
  Row,
  SayRow,
  Shown,
  Lexicon,
} from "@beff/aula-core";
export type { Theme } from "@beff/aula-core";

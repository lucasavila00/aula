// `@beff/aula`: the published authoring API. A chapter module imports `m`, `defineChapter`
// and the rows; a project module imports `defineProject`, and a series module `defineSeries`:
//
//   import { m, defineChapter, paragraph, say, show } from "@beff/aula";
//   import { defineProject } from "@beff/aula";
//
// Checks and renders are the `aula` command (`aula check`, `aula preview`, …), not this package.
// `phonemize` gives the phonemes of a text, to test a reading: `await phonemize("Kokoro")`. It
// loads the engine and the G2P data on its first call (#894).
// Kit Vitest uses `@beff/aula/vitest` as a setup file (it awaits `loadEngine`). `loadEngine`
// stays exported for a custom setup. Other engine helpers (`checkChapter`, `Host`, `./text`,
// `./errors`, `./run`) live in private `@beff/aula-core` only.
export {
  m,
  asset,
  defineChapter,
  defineProject,
  defineSeries,
  embed,
  loadEngine,
  paragraph,
  phonemize,
  pronounce,
  say,
  show,
  voices,
} from "@beff/aula-core";
export type {
  Asset,
  AssetPath,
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
  Readings,
  TextReading,
  ProjectDefinition,
  ProjectFields,
  ProjectFieldsOf,
  ProjectFont,
  SeriesDefinition,
  SeriesFields,
  Music,
  EmbedOptions,
  Row,
  SayRow,
  Shown,
  Lexicon,
  Theme,
  Voice,
} from "@beff/aula-core";

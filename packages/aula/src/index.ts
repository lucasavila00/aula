// `@beff/aula`: the published authoring API. A chapter module imports `m`, `AulaChapter`
// and the rows; a video module imports `AulaVideo`, and a series module `AulaSeries`. Each of
// the three is a plain function that returns a plain object with a `_tag`; `isAulaVideo`,
// `isAulaSeries` and `isAulaChapter` check the tag:
//
//   import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
//   import { AulaVideo } from "@beff/aula";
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
  AulaChapter,
  AulaVideo,
  AulaSeries,
  embed,
  isAulaChapter,
  isAulaSeries,
  isAulaVideo,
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
  AulaChapterFields,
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
  AulaVideoFields,
  AulaVideoFieldsOf,
  FontFile,
  AulaSeriesFields,
  Music,
  EmbedOptions,
  Row,
  SayRow,
  Shown,
  Lexicon,
  Theme,
  Voice,
} from "@beff/aula-core";

// oxlint-disable-next-line typescript/triple-slash-reference -- the type of an import with `?raw` is a global declaration, which an import cannot bring
/// <reference path="./raw.d.ts" />
// `@beff/aula`: the published authoring API. A chapter module imports `m`, `AulaChapter`
// and the rows; a video module imports `AulaVideo`, and a series module `AulaSeries`. Each of
// the three is a plain function that returns a plain object with a `_tag`; `isAulaVideo`,
// `isAulaSeries` and `isAulaChapter` check the tag:
//
//   import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
//   import { AulaVideo } from "@beff/aula";
//
// Checks and renders are the `aula` command (`aula check`, `aula preview`, …), not this package.
// A test of a reading is the command too: `aula tokens <folder>` (#1131).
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
  ProviderPhonemes,
  Reading,
  Theme,
  Voice,
} from "@beff/aula-core";

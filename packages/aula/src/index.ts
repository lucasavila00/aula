// oxlint-disable-next-line typescript/triple-slash-reference -- a wildcard module ("*.png") is only declared in a script file, which no import can load
/// <reference path="./files.d.ts" />
// `@beff/aula`: the published authoring API. A chapter module imports `m`, `AulaChapter`
// and the timeline items; a video module imports `AulaVideo`, and a series module `AulaSeries`. Each of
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
  tagText,
  voices,
} from "@beff/aula-core";
export type {
  Asset,
  Card,
  AulaChapterFields,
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
  TimelineItem,
  SayTimelineItem,
  Lexicon,
  ProviderPhonemes,
  Reading,
  Theme,
  ThemePart,
  Voice,
  ArrowFact,
  ChapterFacts,
  Hooks,
  ObjectFact,
  ParagraphFacts,
  PictureFact,
  RegionFact,
  Rect,
  Report,
  Rule,
  RuleSet,
  Stage,
  TextFact,
  TimedChapter,
  TimedMove,
  TimedParagraph,
  VideoFacts,
} from "@beff/aula-core";

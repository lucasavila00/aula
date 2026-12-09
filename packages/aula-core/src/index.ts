// `@beff/aula`: a chapter module imports `m` (the Manim-style API, ./manim.ts), `defineChapter`
// and the rows; a project module imports `defineProject`, and a series module `defineSeries`:
//
//   import { m, defineChapter, paragraph, say, show } from "@beff/aula";
//   import { defineProject } from "@beff/aula";
//
// readChapter, checkChapter and renderChapter run a chapter, as the CLI and the web app do.
// renderScene runs a Manim construct, with no narration.
export * as m from "./manim.ts";
export {
  defineChapter,
  defineProject,
  defineSeries,
  embed,
  isProjectDefinition,
  isSeriesDefinition,
  seriesVideos,
  paragraph,
  pronounce,
  say,
  show,
  tagText,
} from "./engine.ts";
export { checkChapter, checkFonts, checkLexicon, checkTitle, readChapter, renderChapter, renderScene } from "./run.ts";
export { loadEngine } from "./load.ts";
export { asset } from "./asset.ts";
export type { Asset, AssetPath } from "./asset.ts";
export { phonemize } from "./reading.ts";
export { DEFAULT_VOICE, isVoice, NARRATORS, voices } from "./voices.ts";
export type { Narrator, NarratorInfo, Provider, Voice } from "./voices.ts";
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
  CameraMode,
  Notes,
  ParagraphOptions,
  OpenMove,
  Leaf,
  Pronounce,
  Reading,
  Readings,
  TextReading,
  SceneRun,
  Untimed,
  ProjectDefinition,
  ProjectFields,
  ProjectFieldsOf,
  ProjectFont,
  SeriesDefinition,
  SeriesFields,
  SeriesSection,
  SeriesVideo,
  Music,
  Instant,
  EmbedOptions,
  Row,
  SayRow,
  Screen,
  Shown,
} from "./engine.ts";
export type { ChapterResult, Host, ReadOptions, RenderOptions, StackFrame } from "./run.ts";
export type { Lexicon } from "./lexicon.ts";
export type { Theme } from "./theme.ts";

// `@beff/aula`: a chapter module imports `m` (the Manim-style API, ./manim.ts), `AulaChapter`
// and the timeline items; a video module imports `AulaVideo`, and a series module `AulaSeries`:
//
//   import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
//   import { AulaVideo } from "@beff/aula";
//
// readChapter, checkChapter and renderChapter run a chapter, as the CLI and the web app do.
// renderScene runs a Manim construct, with no narration.
export * as m from "./manim.ts";
export {
  AulaChapter,
  embed,
  isAulaChapter,
  NOTICE_BAND_SHARE,
  noticeBand,
  noticeText,
  paragraph,
  pronounce,
  say,
  show,
  tagText,
} from "./engine.ts";
export {
  AulaSeries,
  AulaVideo,
  isAulaSeries,
  isAulaVideo,
  recommendedVoice,
  resolveVideo,
  resolveVideos,
} from "./video.ts";
export type {
  AulaSeriesFields,
  AulaVideoFields,
  AulaVideoFieldsOf,
  FontFile,
  Music,
  ResolvedVideo,
  SeriesSection,
  VideoInputs,
} from "./video.ts";
export { checkChapter, checkFonts, checkLexicon, checkTitle, readChapter, renderChapter, renderScene } from "./chapter-run.ts";
export { loadEngine } from "./load.ts";
export type { Asset } from "./asset.ts";
export {
  DEFAULT_NARRATION_LANGUAGE,
  DEFAULT_VOICE,
  isNarrationLanguage,
  isVoice,
  NARRATION_LANGUAGES,
  narrationLanguageInfo,
  nonCommercial,
  speaks,
  VOICE_NOTICE,
  voices,
} from "./voices.ts";
export type { NarrationLanguage, NarrationLanguageInfo, NarratorInfo, Provider, Voice } from "./voices.ts";
export { NARRATORS, type Narrator } from "./narrators.ts";
export type {
  Card,
  AulaChapterFields,
  ChapterRun,
  Heading,
  CameraMode,
  ParagraphOptions,
  OpenMove,
  Leaf,
  Pronounce,
  SceneRun,
  Untimed,
  EmbedOptions,
  TimelineItem,
  SayTimelineItem,
} from "./engine.ts";
export type {
  ChapterFacts,
  Hooks,
  Notes,
  ObjectFact,
  ParagraphFacts,
  Report,
  Rule,
  RuleSet,
  Stage,
  TimedChapter,
  VideoFacts,
} from "./rules.ts";
export type {
  ArrowFact,
  PictureFact,
  RegionFact,
  Rect,
  TextFact,
  TimedMove,
  TimedParagraph,
} from "./generated/interfaces/aula-engine-engine.js";
export { seriesFindings } from "./rules.ts";
export type { ChapterResult, Host, StackFrame } from "./run.ts";
export type { ReadOptions, RenderOptions } from "./chapter-run.ts";
export type { Lexicon, ProviderPhonemes, Reading } from "./lexicon.ts";
export { checkThemePart } from "./theme.ts";
export type { Captions, ColorPair, ColorPart, Mode, Theme, ThemePart } from "./theme.ts";

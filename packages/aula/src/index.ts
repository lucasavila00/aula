// oxlint-disable-next-line typescript/triple-slash-reference -- a wildcard module ("*.png") is only declared in a script file, which no import can load
/// <reference path="./files.d.ts" preserve="true" />
// oxlint-disable-next-line typescript/triple-slash-reference -- the engine classes are `Disposable`: a project with an older `lib` gets the type from here
/// <reference lib="esnext.disposable" preserve="true" />
// `@beff/aula`: the published authoring API. A chapter module imports `m`, `AulaChapter`
// and the timeline items; a video module imports `AulaVideo`, a playlist module `AulaPlaylist` and a
// library module `AulaLibrary`. Each is a plain function that returns a plain object with a `_tag`;
// `isAulaVideo`, `isAulaPlaylist`, `isAulaLibrary` and `isAulaChapter` check the tag:
//
//   import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
//   import { AulaVideo } from "@beff/aula";
//
// Checks and renders are the `aula` command (`aula check`, `aula preview`, …). readChapter,
// checkChapter and renderChapter run a chapter, as the CLI and the web app do; renderScene runs a
// Manim construct, with no narration. They and `m.*` work inside an aula run:
// `await using run = await videoRun(capabilities)`.
/** The Manim-style API of aula: mobjects, animations, rate functions, colours, vectors, the
 * theme and the chapter card (`m.Circle`, `m.FadeIn`, `m.theme`). */
export * as m from "./manim.ts";
export {
  AulaChapter,
  embed,
  isAulaChapter,
  NOTICE_BAND_SHARE,
  noticeText,
  paragraph,
  pronounce,
  say,
  show,
  tagText,
} from "./engine.ts";
export {
  AulaLibrary,
  AulaPlaylist,
  AulaVideo,
  isAulaLibrary,
  isAulaPlaylist,
  isAulaVideo,
  resolveChapters,
  resolveVideo,
  resolveVideos,
} from "./video.ts";
export { AulaThumbnail, isAulaThumbnail } from "./thumbnail.ts";
export {
  checkChapter,
  checkFonts,
  checkLexicon,
  readChapter,
  renderChapter,
  renderScene,
  renderThumbnail,
  walkChapter,
  withProjectFonts,
} from "./chapter-run.ts";
export { videoRun } from "./run-engine.ts";
/** The tracks of aula's music: the ids of the tracks of the stem library (aula-ost). */
export { TRACKS } from "aula-engine";
export { endsSentence, matchesGlob, projectFindings, rulesOf, playlistFindings } from "./rules.ts";
export { checkThemePart, themePartProblems } from "./theme.ts";

// The types that the code of this repository imports from `@beff/aula`. The build of the package adds all the types of
// all the modules, also those of aula-engine (scripts/build.ts).
export type { Lazy } from "./thumbnail.ts";
export type { FontFile, LazyVideo, ResolvedPlaylist, ResolvedRoot, ResolvedVideo, VideoInputs } from "./video.ts";
export type {
  Asset,
  AssetsCapability,
  HighlightCapability,
  Lexicon,
  NarrationLanguage,
  ProjectFacts,
  Rect,
  RegionFact,
  RunStorageCapability,
  TexCapability,
  TextFact,
  TimedParagraph,
} from "aula-engine";
export type { Card, Leaf, OpenMove, ParagraphOptions, Pronounce, SayTimelineItem, TimelineItem } from "./engine.ts";
export type {
  ChapterFacts,
  NoOptions,
  // No code here uses it: it is for the rules that a project writes.
  ObjectFact,
  ParagraphFacts,
  Report,
  Rule,
  // `declare module "@beff/aula"` of a theme package adds its rules to it.
  RuleOptions,
  RuleOptionsOf,
  Stage,
  TimedChapter,
  VideoFacts,
} from "./rules.ts";
export type { Captions, Theme, ThemePart } from "./theme.ts";
// Two modules have this name: this line says which one the package gives it to.
export type { Point } from "aula-engine";

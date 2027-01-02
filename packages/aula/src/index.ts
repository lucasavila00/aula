// oxlint-disable-next-line typescript/triple-slash-reference -- a wildcard module ("*.png") is only declared in a script file, which no import can load
/// <reference path="./files.d.ts" preserve="true" />
/// <reference lib="esnext.disposable" preserve="true" />
// `@beff/aula`: the published authoring API. A chapter module imports `m`, `AulaChapter`
// and the timeline items. Each is a plain function that returns a plain object with a `_tag`:
//
//   import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
//
// It has only what an author calls. The functions that run a chapter are in `commands.ts`: only the `aula` program calls
// them. `m.*` works while the program runs the code of a video.
/** The Manim-style API of aula: mobjects, animations, rate functions, colours, vectors, the
 * theme and the chapter card (`m.Circle`, `m.FadeIn`, `m.theme`). */
export * as m from "./manim.ts";
export {
  AulaChapter,
  AulaIntro,
  embed,
  NOTICE_BAND_SHARE,
  paragraph,
  pronounce,
  say,
  show,
  tagText,
} from "./engine.ts";
export { AulaDrawing } from "./drawing.ts";
/** The tracks of aula's music: the ids of the tracks of the stem library (aula-ost). */
export { TRACKS } from "aula-engine";
export { count, durationText } from "./numbers.ts";
export { endsSentence, matchesGlob } from "./rules.ts";

// The types that the code of this repository imports from `@beff/aula`. The build of the package adds all the types of
// all the modules, also those of aula-engine and of aula-contract (scripts/build.ts).
export type { FontFile, LazyVideo, ResolvedVideo, VideoInputs, VideoPart } from "./video.ts";
export type { NarrationLanguage } from "aula-contract";
export type {
  Asset,
  AssetsCapability,
  HighlightCapability,
  Lexicon,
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
export type { Captions, Theme, ThemeFile, ThemePart } from "./theme.ts";
// Two modules have this name: this line says which one the package gives it to.
export type { Point } from "aula-engine";

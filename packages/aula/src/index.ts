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

// All the types, also those of aula-engine. A new type needs no line here: only a new module does. When two
// modules have a type with the same name, the compiler reports it: give one of them another name.
export type * from "./animations.ts";
export type * from "./braces.ts";
export type * from "./card.ts";
export type * from "./chapter-run.ts";
export type * from "./colors.ts";
export type * from "./engine.ts";
export type * from "./geometry.ts";
export type * from "./graph.ts";
export type * from "./graphing.ts";
export type * from "./logo.ts";
export type * from "./mobjects.ts";
export type * from "./pointcloud.ts";
export type * from "./rates.ts";
export type * from "./rules.ts";
export type * from "./run-engine.ts";
export type * from "./tables.ts";
export type * from "./text-layouts.ts";
export type * from "./theme.ts";
export type * from "./thumbnail.ts";
export type * from "./utils.ts";
export type * from "./vector-field.ts";
export type * from "./video.ts";
export type * from "aula-engine/types";
// aula-engine has a value with the name of this type, and pointcloud.ts has a function with the name of the type `Point`.
export type { Lazy } from "./thumbnail.ts";
export type { Point } from "aula-engine/types";

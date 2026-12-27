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
export type {
  AulaLibraryFields,
  AulaPlaylistFields,
  AulaVideoFields,
  AulaVideoFieldsOf,
  FontFile,
  LazyVideo,
  Music,
  ResolvedMusic,
  ResolvedRoot,
  ResolvedPlaylist,
  ResolvedVideo,
  VideoInputs,
} from "./video.ts";
export { AulaThumbnail, isAulaThumbnail } from "./thumbnail.ts";
export type { Lazy } from "./thumbnail.ts";
export {
  checkChapter,
  checkFonts,
  checkLexicon,
  checkNarrator,
  chapterClips,
  readChapter,
  renderChapter,
  renderScene,
  renderThumbnail,
  walkChapter,
  withProjectFonts,
} from "./chapter-run.ts";
export { videoRun } from "./run-engine.ts";
export type { RunCapabilities } from "./run-engine.ts";
export type {
  Either,
  Assets,
  AssetsCapability,
  BedDucks,
  BedMix,
  CoreModule,
  EngineClient,
  FileUrl,
  Glyph,
  Highlight,
  HighlightCapability,
  HighlightedCode,
  SourceCode,
  MusicInstrument,
  MusicTrack,
  RunStorage,
  RunStorageCapability,
  LazyScope,
  PinnedFile,
  SceneFile,
  ScenePicture,
  TexCapability,
  TexClient,
} from "aula-engine";
export type { Asset } from "aula-engine";
/** The tracks of aula's music: the ids of the tracks of the stem library (aula-ost). */
export { TRACKS } from "aula-engine";
export { catalogLanguage, catalogVoice } from "aula-engine";
export type { Gender, LanguageFiles, LanguageInfo, NarrationCatalog, NarrationLanguage, Voice } from "aula-engine";
export type {
  AutoZoomOptions,
  Camera,
  CameraAreaSettings,
  CameraEffectAnimate,
  CameraEffectAnimation,
  CameraFocus,
  CameraFocusSettings,
  CameraFrame,
  CameraFrameAnimation,
  CameraLight,
  CameraLightSettings,
  FrameSize,
  ZoomedCamera,
  ZoomedDisplayMobject,
  Card,
  AulaChapterFields,
  ChapterRun,
  Heading,
  AmbientMotion,
  ParagraphOptions,
  OpenMove,
  Leaf,
  Pronounce,
  SceneRun,
  Untimed,
  EmbedOptions,
  TimelineItem,
  TimelineItemData,
  SayTimelineItem,
  ITEM,
  PRONOUNCE,
  SAY,
} from "./engine.ts";
export type {
  ChapterFacts,
  Hooks,
  NoOptions,
  Notes,
  ObjectFact,
  OptionsOf,
  ParagraphFacts,
  Report,
  Rule,
  RuleOptions,
  RuleOptionsOf,
  RuleSetting,
  RuleSeverity,
  Stage,
  TimedChapter,
  VideoFacts,
} from "./rules.ts";
export type {
  ArrowFact,
  CameraFact,
  PictureFact,
  SceneWeight,
  LineWeight,
  RegionFact,
  RepositoryFacts,
  RepositoryFile,
  RepositoryImport,
  RepositoryModule,
  RepositoryVideo,
  Rect,
  TextFact,
  TimedMove,
  TimedParagraph,
} from "aula-engine";
export { endsSentence, matchesGlob, repositoryFindings, rulesOf, playlistFindings } from "./rules.ts";
export type { ChapterResult, Host, StackFrame } from "aula-engine";
export type {
  ChapterClip,
  ChapterText,
  CuePlace,
  Diagnostic,
  DrawnTimeline,
  Embed,
  EmbedKind,
  Frame,
  MediaSource,
  Move,
  Narration,
  NarrationCue,
  NarrationSentence,
  NarrationWord,
  Note,
  Pace,
  PaceParagraph,
  PaceStretch,
  ParagraphText,
  ParagraphView,
  Piece,
  Related,
  Say,
  SayPart,
  Severity,
  Still,
  StillEmbed,
} from "aula-engine";
export type { ChapterCheckOptions, FontProject, ReadOptions, RenderOptions } from "./chapter-run.ts";
export type { Lexicon, Reading } from "aula-engine";
export { checkThemePart, themePartProblems } from "./theme.ts";
export type { Captions, Theme, ThemePart, Track } from "./theme.ts";

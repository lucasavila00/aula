// aula-engine: the TypeScript side of the engine component: `engineClient`, the run of a chapter on the
// engine (stack frames, the host, diagnostics), the sampler, the assets, the errors, the text rules
// of the engine, the lexicon and the voice ids. `@beff/aula` builds the authoring API on it.
export {
  ASSET_EXTENSIONS,
  takesFile,
  assetModule,
  assetName,
  fileAsset,
  isAsset,
  isAssetFile,
  isDiagnostic,
  notAsset,
  ownModule,
  resolveAsset,
} from "./asset.ts";
export type { Asset, AssetPlace, AssetUse, ResolvedAsset } from "./asset.ts";
export { captionAt } from "./caption.ts";
export { diagnosticsOf, planned, wrongArgument } from "./diagnostics.ts";
export { AulaError, Problems, aulaError, fault, inStep, parseJson, settled } from "./errors.ts";
export type { Either } from "./errors.ts";
export { PAGE_DATA_ID } from "./site.ts";
export type { Listing, Playlist, Video } from "./site.ts";
export type {
  Animation,
  Chapter,
  Mobject,
  Tracker,
  ArrowFact,
  CameraFact,
  CapStyle,
  CaptionBlock,
  CaptionColors,
  CaptionSize,
  CaptionWord,
  CaptionsMode,
  ChapterClip,
  ChapterSource,
  CheckLines,
  ModuleGraph,
  LoadedVideo,
  CuePlace,
  DrawnTimeline,
  ClipFile,
  ExportClip,
  FaceStyle,
  FontDefaults,
  Glyph,
  GraphLayout,
  JointType,
  LoadedFont,
  Narration,
  HighlightedCode,
  NarrationCue,
  NarrationSentence,
  NarrationWord,
  NumberSettings,
  Pace,
  Piece,
  PaceParagraph,
  PaceStretch,
  ParagraphView,
  PictureFact,
  Rate,
  RateName,
  Rect,
  RegionFact,
  RepositoryFacts,
  RepositoryFile,
  RepositoryImport,
  RepositoryModule,
  RepositoryVideo,
  RepositoryInfo,
  Result,
  RoleFont,
  SayPart,
  ScriptCue,
  Sheet,
  SpokenCue,
  StageFacts,
  Still,
  StillEmbed,
  TextFact,
  TextRole,
  TextSlant,
  TimedMove,
  TimedParagraph,
  TimedVideo,
  Time,
  TimelineEntry,
  VideoChapter,
  VideoClip,
  VideoCue,
  VideoFormat,
} from "./generated/interfaces/aula-engine-engine.js";
export type {
  ChapterText,
  Color,
  Diagnostic,
  Embed,
  EmbedKind,
  Frame,
  Location,
  Move,
  Note,
  ParagraphText,
  Point,
  Related,
  Say,
  Severity,
} from "./generated/interfaces/aula-engine-types.js";
export { READING_FORM, badReadings, lexiconEntries, readingProblem } from "./lexicon.ts";
export type { Lexicon, Reading } from "./lexicon.ts";
export { Lazy } from "./lazy.ts";
export type { LazyScope } from "./lazy.ts";
export { once, memoryStorage } from "./run-storage.ts";
export type { RunStorage, RunStorageCapability } from "./run-storage.ts";
export { getCatalogMemoized } from "./run-engine.ts";
export { getEngine, getEngineMemoized, engineClient, getEngineModulesMemoized } from "./load.ts";
export type { CoreModule, EngineClient } from "./load.ts";
export type { Assets, AssetsCapability, FileUrl, Highlight, HighlightCapability, SourceCode } from "./files.ts";
export type { BedPick } from "./generated/interfaces/aula-engine-music.js";
export type { CueSpeech, Sentence, SentenceSpeech } from "./generated/interfaces/aula-engine-tts.js";
export type {
  ChapterCheck,
  ChapterDrawing,
  ChapterDraws,
  ChapterRead,
  ChapterStep,
  CheckedChapters,
  CueTime,
  DrawKeeps,
  MeasuredCue,
  Script,
  UnclearWord,
  VideoText,
} from "./generated/narration.ts";
export type {
  ChapterFindings,
  CheckedChapter,
  CheckedTimeline,
  CheckedVideo,
  CheckEnd,
  CheckOptions,
  CheckRun,
  CheckTarget,
  PreviewCheck,
  PreviewTiming,
  SnapshotVideo,
  VideoOutcome,
  WordNote,
} from "./generated/check.ts";
export type { ViewName } from "./generated/interfaces/aula-engine-site.js";
export type {
  BedDucks,
  BedMix,
  Gender,
  HostedFile,
  LanguageFiles,
  LanguageInfo,
  MusicInstrument,
  MusicTrack,
  NarrationCatalog,
  NarrationLanguage,
  PinnedFile,
  SiteList,
  SiteListPlaylist,
  SiteListVideo,
  Voice,
} from "./generated/site.ts";
export { faviconHref, faviconLink, inlineMark } from "./mark.ts";
export { PAGE_STYLE, PAGE_STYLE_MEDIA, PAGE_TOKENS } from "./page-tokens.ts";
export {
  FPS,
  stackHost,
  TITLE,
  chapterNames,
  definedAt,
  diagnosticOf,
  engineCall,
  error,
  isError,
  propertyOf,
  stackFrames,
} from "./run.ts";
export type { ChapterResult, Host, MediaSource, StackFrame } from "./run.ts";
export { OP, SamplerModule, SceneSampler, getSamplerMemoized } from "./sampler.ts";
export type { LoadRequest, SavedVideo, SpokenSentence, VideoPiece } from "./saved-video.ts";
export type { FrameCommands, SceneInfo, TextureLevel } from "./sampler.ts";
export { readScene } from "./scene.ts";
export type { SceneData } from "./scene.ts";
export type {
  LineWeight,
  SceneFile,
  SceneKey,
  SceneLayer,
  ScenePicture,
  SceneWeight,
} from "./generated/interfaces/aula-engine-engine.js";
export {
  BLACK,
  CLIP_TYPES,
  DEFAULT_ARROW_TIP_LENGTH,
  DEFAULT_DOT_RADIUS,
  DEFAULT_FONT_SIZE,
  DEFAULT_STROKE_WIDTH,
  DL,
  DOWN,
  DR,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  KIND,
  LARGE_BUFF,
  LAYER,
  LEFT,
  MED_LARGE_BUFF,
  MED_SMALL_BUFF,
  NOTICE_BAND,
  OP_WORDS,
  ORIGIN,
  PIXEL_WIDTH,
  PURE_YELLOW,
  RIGHT,
  SMALL_BUFF,
  TRACKS,
  UL,
  UP,
  UR,
  VIDEO_PAGE_MARK,
  VIEWS,
  WHITE,
} from "./generated/constants.ts";
export { getTexMemoized, texClientOf } from "./tex.ts";
export type { TexCapability, TexClient } from "./tex.ts";
export {
  chapterNarration,
  engineCues,
  estimateNarration,
  paragraphFrames,
  scriptCues,
  scriptMarkdown,
  timeline,
  videoMarkdown,
  videoPace,
  videoText,
} from "./text.ts";
export type { NarratedVideo, NarrationScript } from "./text.ts";
export { importUserModule, runUserCode } from "./user-code.ts";
export { catalogLanguage, catalogVoice } from "./voices.ts";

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
  isModuleFile,
  missingFile,
  notAsset,
  ownModule,
  resolveAsset,
  unknownFile,
} from "./asset.ts";
export type { Asset, AssetPlace, AssetUse, ImportProblem, ResolvedAsset } from "./asset.ts";
export { captionAt } from "./caption.ts";
export { diagnosticsOf, planned, wrongArgument } from "./diagnostics.ts";
export { AulaError, Problems, aulaError, fault, inStep, parseJson, settled } from "./errors.ts";
export type { Either } from "./errors.ts";
export { PAGE_DATA_ID } from "./site.ts";
export type { Listing, Series, Video } from "./site.ts";
export type {
  Animation,
  Chapter,
  ProjectLexicon,
  Mobject,
  Tracker,
  ArrowFact,
  CapStyle,
  CaptionBlock,
  CaptionColors,
  CaptionSize,
  CaptionWord,
  CaptionsMode,
  ChapterClip,
  ChapterSource,
  ChapterFindings,
  CheckEnd,
  CheckLines,
  CheckedChapter,
  OrderChecked,
  BundleGraph,
  BundleVideo,
  CheckedVideo,
  CheckOptions,
  CheckTarget,
  CuePlace,
  DrawnTimeline,
  ClipFile,
  ExportClip,
  FaceStyle,
  FontDefaults,
  Glyph,
  GraphLayout,
  JointType,
  LexiconEntry,
  LoadedFont,
  Narration,
  Overlay,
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
  FileKind,
  RepositoryFacts,
  RepositoryFile,
  RepositoryImport,
  RepositoryModule,
  RepositoryVideo,
  RepositoryInfo,
  TreeFile,
  Result,
  RoleFont,
  SayPart,
  SayReading,
  ScriptCue,
  Sheet,
  SnapshotChapter,
  SnapshotMusic,
  SnapshotVideo,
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
  UnclearKind,
  UnclearWord,
  VideoChapter,
  VideoClip,
  VideoCue,
  VideoFormat,
  WordReading,
  CommandName,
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
  Readers,
  Related,
  Say,
  Severity,
} from "./generated/interfaces/aula-engine-types.js";
export { hasPending, register, takePending } from "./host.ts";
export { READING_FORM, badReadings, lexiconEntries, rawReading, readingProblem } from "./lexicon.ts";
export type { Lexicon, FamilyPhonemes, Reading } from "./lexicon.ts";
export { Lazy } from "./lazy.ts";
export type { LazyScope } from "./lazy.ts";
export { once, memoryStorage } from "./run-storage.ts";
export type { RunStorage, RunStorageCapability } from "./run-storage.ts";
export { getLexiconMemoized } from "./run-engine.ts";
export type { LexiconOf } from "./run-engine.ts";
export { getEngine, getEngineMemoized, engineClient, getEngineModulesMemoized, textEngine } from "./load.ts";
export type { CoreModule, EngineClient } from "./load.ts";
export type { Assets, AssetsCapability, EngineFiles, EngineFilesCapability, FileUrl } from "./files.ts";
export type { BedPick } from "./generated/interfaces/aula-engine-music.js";
export type {
  CueKey,
  CuePhonemes,
  KeptClock,
  KeptReference,
  KeptTiming,
  NoSpeech,
  TokenBatch,
} from "./generated/interfaces/aula-engine-tts.js";
export type {
  BedDucks,
  BedMix,
  HostedFile,
  MusicInstrument,
  MusicTrack,
  DownloadFailure,
  PagePath,
  Paths as SitePaths,
  PinnedFile,
  SeriesPaths,
  SiteList,
  SiteListSeries,
  SiteListVideo,
  SiteHost,
  SiteOptions,
  SiteRoot,
  SiteVideo,
  VideoPaths,
  ViewName,
} from "./generated/interfaces/aula-engine-site.js";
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
export type { FrameCommands, SceneInfo, TextureLevel } from "./sampler.ts";
export { readScene } from "./scene.ts";
export type { SceneData } from "./scene.ts";
export type { SceneKey, SceneLayer } from "./generated/interfaces/aula-engine-engine.js";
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
  PROVIDE,
  PURE_YELLOW,
  RIGHT,
  SLOT,
  SMALL_BUFF,
  TRACKS,
  UL,
  UP,
  UR,
  VIDEO_PAGE_MARK,
  VIEWS,
  WHITE,
} from "./generated/constants.ts";
export { importTex } from "./tex.ts";
export type { TexCapability, TexClient } from "./tex.ts";
export {
  chapterNarration,
  estimateNarration,
  narrationScript,
  paragraphFrames,
  phonemize,
  scriptMarkdown,
  timeline,
  unclearWords,
  unclearWordsFrom,
  videoMarkdown,
  videoPace,
} from "./text.ts";
export { importUserModule, runUserCode } from "./user-code.ts";
export { catalogLanguage, catalogVoice, getCatalogMemoized } from "./voices.ts";
export type { NarrationLanguage } from "./generated/interfaces/aula-engine-types.js";
export type {
  Gender,
  LanguageFiles,
  LanguageInfo,
  NarrationCatalog,
  Family,
  Prepare,
  Voice,
  VoicePins,
} from "./generated/interfaces/aula-engine-site.js";

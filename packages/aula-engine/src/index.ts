// aula-engine: the TypeScript side of the engine component: `engineClient`, the run of a chapter on the
// engine (stack frames, the host, diagnostics), the sampler, the assets, the errors, the text rules
// of the engine, the lexicon and the voice ids. `@beff/aula` builds the authoring API on it.
export {
  ASSET_EXTENSIONS,
  assetModule,
  assetName,
  fileAsset,
  importError,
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
  TimedText,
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
  Providers,
  Related,
  Say,
  Severity,
} from "./generated/interfaces/aula-engine-types.js";
export { hasPending, register, takePending } from "./host.ts";
export { READING_FORM, badReadings, lexiconEntries, rawReading, readingProblem } from "./lexicon.ts";
export type { Lexicon, ProviderPhonemes, Reading } from "./lexicon.ts";
export { Lazy } from "./lazy.ts";
export type { LazyScope } from "./lazy.ts";
export { once, memoryStorage } from "./run-storage.ts";
export type { RunStorage, RunStorageCapability } from "./run-storage.ts";
export {
  getLexiconMemoized,
  openRun,
  runDefaultVoice,
  runEngine,
  runLexicon,
  runRandom,
  runTex,
  seededRandom,
} from "./run-engine.ts";
export type { LexiconOf } from "./run-engine.ts";
export {
  getEngineMemoized,
  engineClient,
  getEngineModulesMemoized,
  getG2pMemoized,
  getTaggerMemoized,
  textEngine,
} from "./load.ts";
export type { CoreModule, EngineClient, EngineModules, TaggerLanguage } from "./load.ts";
export type { Assets, AssetsCapability, EngineFs, EngineFsCapability, FileUrl } from "./files.ts";
export type { BedPick } from "./generated/interfaces/aula-engine-music.js";
export type { Effect, InstallStep, ShownEffect } from "./generated/interfaces/aula-engine-install.js";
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
  BundleFile,
  HostedFile,
  LanguageFiles,
  MusicInstrument,
  MusicTrack,
  PageMusic,
  PagePath,
  PageVideo,
  Paths as SitePaths,
  PinnedFile,
  SeriesPaths,
  SiteBundle,
  SiteBundleSeries,
  SiteBundleVideo,
  SiteContent,
  SiteFile,
  SiteFilesOptions,
  SiteListedSeries,
  SiteListedVideo,
  SiteListing,
  SiteOptions,
  SiteRemoval,
  SiteRoot,
  SiteVideo,
  VideoPaths,
  ViewName,
} from "./generated/interfaces/aula-engine-site.js";
export { faviconHref, faviconLink, inlineMark } from "./mark.ts";
export { PAGE_STYLE, PAGE_STYLE_MEDIA, PAGE_TOKENS } from "./page-tokens.ts";
export {
  FPS,
  nodeHost,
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
  DL,
  DOWN,
  DR,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  KIND,
  LAYER,
  LEFT,
  NOTICE_BAND,
  OP_WORDS,
  ORIGIN,
  PIXEL_WIDTH,
  RIGHT,
  SLOT,
  UL,
  UP,
  UR,
  VIDEO_PAGE_MARK,
  WHITE,
} from "./generated/constants.ts";
export { importTex } from "./tex.ts";
export type { TexCapability, TexClient, TexSource } from "./tex.ts";
export {
  chapterNarration,
  estimateNarration,
  llmsTxt,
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
export {
  VOICE_NOTICE,
  catalogLanguage,
  catalogVoice,
  getCatalogMemoized,
  nonCommercial,
  taggedLanguage,
} from "./voices.ts";
export type { NarrationLanguage } from "./generated/interfaces/aula-engine-types.js";
export type {
  Gender,
  LanguageInfo,
  NarrationCatalog,
  Provider,
  Voice,
  VoicePins,
} from "./generated/interfaces/aula-engine-site.js";

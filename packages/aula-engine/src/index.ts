// aula-engine: the TypeScript side of the engine component: `loadEngine`, the run of a chapter on the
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
export { Problems, asErrors, diagnosticsOf, wrongArgument } from "./diagnostics.ts";
export { AulaError, aulaError, fault, inStep, settled } from "./errors.ts";
export type { Either } from "./errors.ts";
export type {
  Animation,
  Chapter,
  Mobject,
  Tracker,
  ArrowFact,
  CapStyle,
  CaptionBlock,
  CaptionColors,
  CaptionSize,
  CaptionWord,
  ChapterClip,
  ChapterSource,
  CuePlace,
  DrawnTimeline,
  ClipFile,
  FaceStyle,
  FontDefaults,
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
  PictureFact,
  Rate,
  RateName,
  Rect,
  RegionFact,
  Result,
  RoleFont,
  SayPart,
  ScriptCue,
  SpokenCue,
  StageFacts,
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
export {
  compileEngineModules,
  engine,
  engineMemoryBytes,
  engineModules,
  G2P_FILES,
  initG2p,
  initTagger,
  initText,
  isComponentError,
  loadEngine,
  music,
  tts,
  useEngineModules,
  readG2pFile,
  useG2pFiles,
  useTaggerFiles,
} from "./load.ts";
export type { TaggerFiles, TaggerLanguage } from "./load.ts";
export type { CuePhonemes, TokenBatch } from "./generated/interfaces/aula-engine-tts.js";
export { faviconHref, faviconLink, inlineMark } from "./mark.ts";
export { MAX_CLIP_BYTES, megabytes, probeMedia } from "./media.ts";
export type { MediaSource } from "./media.ts";
export { NARRATORS } from "./narrators.ts";
export type { Narrator } from "./narrators.ts";
export { PAGE_STYLE, PAGE_STYLE_MEDIA, PAGE_TOKENS } from "./page-tokens.ts";
export { MAX_PICTURE_BYTES, MAX_PICTURE_PIXELS, probePicture } from "./picture.ts";
export type { Picture } from "./picture.ts";
export {
  FPS,
  NODE,
  TITLE,
  chapterNames,
  definedAt,
  diagnosticOf,
  error,
  framePath,
  isError,
  parseFrame,
  propertyOf,
  v8Frames,
} from "./run.ts";
export type { ChapterResult, Host, StackFrame } from "./run.ts";
export { KIND, LAYER, OP, SLOT, SamplerModule, SceneSampler, loadSampler, sceneInfo, sceneLayers } from "./sampler.ts";
export type { FrameCommands, SceneInfo, SceneKey, SceneLayer, TextureLevel } from "./sampler.ts";
export { loadTex, texGlyphs } from "./tex.ts";
export {
  chapterNarration,
  check,
  estimateNarration,
  llmsTxt,
  narrationScript,
  paragraphAt,
  paragraphFrames,
  paragraphTexts,
  phonemize,
  renderDiagnostic,
  scriptMarkdown,
  setNarrationLanguage,
  soundStart,
  timeline,
  unclearWords,
  unclearWordsFrom,
  videoMarkdown,
  videoPace,
  videoTimeline,
  words,
} from "./text.ts";
export { importUserModule, runUserCode } from "./user-code.ts";
export {
  DEFAULT_NARRATION_LANGUAGE,
  DEFAULT_VOICE,
  NARRATION_LANGUAGES,
  VOICE_NOTICE,
  isNarrationLanguage,
  isVoice,
  narrationLanguageInfo,
  nonCommercial,
  speaks,
  voices,
} from "./voices.ts";
export type { NarrationLanguage, NarrationLanguageInfo, NarratorInfo, Provider, Voice } from "./voices.ts";

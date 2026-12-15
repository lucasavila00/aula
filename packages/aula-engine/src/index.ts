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
  CaptionText,
  CaptionWord,
  ClipFile,
  FaceStyle,
  FontDefaults,
  JointType,
  LexiconEntry,
  LoadedFont,
  Narration,
  NarrationCue,
  NarrationSentence,
  NarrationWait,
  NarrationWord,
  NumberSettings,
  Pace,
  PaceParagraph,
  PaceStretch,
  PictureFact,
  PlayedEmbed,
  Rate,
  RateName,
  Rect,
  RegionFact,
  Result,
  RoleFont,
  SayPart,
  ScriptCue,
  StageFacts,
  TextFact,
  TextRole,
  TextSlant,
  TimedMove,
  TimedParagraph,
  TimedText,
  TimelineEntry,
  UnclearKind,
  UnclearWord,
  WordReading,
} from "./generated/interfaces/aula-engine-engine.js";
export type { MixSound, MusicChapter } from "./generated/interfaces/aula-engine-music.js";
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
export {
  compileEngineModules,
  engine,
  engineMemoryBytes,
  engineModules,
  g2pData,
  initG2p,
  isComponentError,
  loadEngine,
  music,
  tts,
  useEngineModules,
  useG2pData,
} from "./load.ts";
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
  LEAD_MARGIN,
  TRAIL_MARGIN,
  caption,
  captionTexts,
  chapterCaptions,
  chapterNarration,
  check,
  delayNarration,
  estimateNarration,
  narrationScript,
  paragraphAt,
  paragraphFrames,
  phonemize,
  phonemizeEs,
  phonemizeMany,
  phonemizePtBr,
  phonemizeWithUnknowns,
  renderDiagnostic,
  scriptMarkdown,
  setNarrationLanguage,
  srtText,
  subtitleLanguage,
  timeline,
  unclearWords,
  unclearWordsFrom,
  videoCaptions,
  videoPace,
  words,
} from "./text.ts";
export type { CaptionOverlay } from "./text.ts";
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

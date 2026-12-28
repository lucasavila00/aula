// aula-engine: the TypeScript side of the engine component: `engineClient`, the run of a chapter on the
// engine (stack frames, the host, diagnostics), the sampler, the assets, the errors, the text rules
// of the engine, the lexicon and the voice ids. `@beff/aula` builds the authoring API on it.
export {
  ASSET_EXTENSIONS,
  takesFile,
  assetName,
  fileAsset,
  isAsset,
  notAsset,
  ownModule,
  resolveAsset,
} from "./asset.ts";
export { captionAt } from "./caption.ts";
export { diagnosticsOf } from "./diagnostics.ts";
export { AulaError, Problems, fault, isDiagnostic, parseJson, settled } from "./errors.ts";
export { PAGE_DATA_ID } from "./site.ts";
export { READING_FORM, badReadings, readingProblem } from "./lexicon.ts";
export { Lazy } from "./lazy.ts";
export { once, memoryStorage } from "./run-storage.ts";
export { getEngine, getEngineMemoized } from "./load.ts";
export { faviconHref, faviconLink, inlineMark } from "./mark.ts";
export { PAGE_STYLE, PAGE_STYLE_MEDIA, PAGE_TOKENS } from "./page-tokens.ts";
export {
  FPS,
  stackHost,
  chapterNames,
  definedAt,
  diagnosticOf,
  engineCall,
  error,
  isError,
  propertyOf,
  stackFrames,
} from "./run.ts";
export { OP, SamplerModule, SceneSampler, getSamplerMemoized } from "./sampler.ts";
export { readScene } from "./scene.ts";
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
export { estimateNarration, videoText } from "./text.ts";
export { importUserModule, runUserCode } from "./user-code.ts";

// The types that other packages of this repository import. The build of `@beff/aula` exports all the types.
export type { Asset, AssetPlace, AssetUse, ResolvedAsset } from "./asset.ts";
export type { Either } from "./errors.ts";
export type { Listing } from "./site.ts";
export type {
  AnimationHandle,
  ArrowFact,
  CameraEffect,
  CameraEffectChange,
  CameraFact,
  CapStyle,
  CaptionBlock,
  ChapterHandle,
  FinishedChapter,
  ChapterText,
  ClipFile,
  Color,
  Diagnostic,
  DrawnTimeline,
  FaceStyle,
  FontDefaults,
  GraphLayout,
  JointType,
  LoadedFont,
  Location,
  MobjectHandle,
  Narration,
  NumberSettings,
  Pace,
  ParagraphText,
  PictureFact,
  Point,
  Rate,
  RateName,
  Rect,
  RegionFact,
  Result,
  RoleFont,
  SayPart,
  SceneFile,
  SceneLayer,
  SceneWeight,
  StageFacts,
  TextFact,
  TextRole,
  TextSlant,
  Time,
  TimedMove,
  TimedParagraph,
  TimedVideo,
  TrackerHandle,
  VideoChapter,
  ViewName,
} from "./generated/component-types.ts";
export type { Lexicon, Reading } from "./lexicon.ts";
export type { RunStorage, RunStorageCapability } from "./run-storage.ts";
export type { CoreModule, EngineClient } from "./load.ts";
export type { Assets, AssetsCapability, FileUrl, Highlight, HighlightCapability } from "./files.ts";
export type { ChapterDrawing, ChapterRead, ChapterStep } from "./generated/narration.ts";
export type {
  ChapterDrawn,
  ListedVideo,
  LoadStep,
  LoadedVideo,
  PreviewDrawn,
  ProjectFacts,
  ProjectStep,
  RuleFindings,
  RulesStep,
  SceneDrawn,
  ThumbnailDrawn,
} from "./generated/check.ts";
export type { CaptionColors, CaptionSize } from "./generated/contract.ts";
export type {
  BedMix,
  HostedFile,
  NarrationLanguage,
  SiteList,
  SiteListPlaylist,
  SiteListVideo,
} from "./generated/site.ts";
export type { ChapterResult, ClipSource, Host, MediaSource, StackFrame } from "./run.ts";
export type { VideoPiece } from "./saved-video.ts";
export type { Behind, FrameCommands, SceneInfo, TextureLevel } from "./sampler.ts";
export type { TexCapability, TexClient } from "./tex.ts";

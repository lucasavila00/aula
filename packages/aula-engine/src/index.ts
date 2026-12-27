// aula-engine: the TypeScript side of the engine component: `engineClient`, the run of a chapter on the
// engine (stack frames, the host, diagnostics), the sampler, the assets, the errors, the text rules
// of the engine, the lexicon and the voice ids. `@beff/aula` builds the authoring API on it.
export {
  ASSET_EXTENSIONS,
  takesFile,
  assetName,
  fileAsset,
  isAsset,
  isDiagnostic,
  notAsset,
  ownModule,
  resolveAsset,
} from "./asset.ts";
export { captionAt } from "./caption.ts";
export { diagnosticsOf } from "./diagnostics.ts";
export { AulaError, Problems, fault, parseJson, settled } from "./errors.ts";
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
export type * from "./types.ts";

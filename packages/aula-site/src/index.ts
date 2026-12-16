// aula-site: the data of a site (the site bundle, the page titles, the media types), the views of
// a video (markdown, slides), the UI strings of the player and the splash.
export { chapterCount, listedVideos, nextOf, nextSeries, shownAt, titleOf } from "./library.ts";
export type { Shown } from "./library.ts";
export { llmsTxt, paragraphText, videoMarkdown } from "./markdown.ts";
export { contentType, pageTitle } from "./site.ts";
export type { SiteBundle, SiteBundleJson, VideoThumbnail } from "./site.ts";
export {
  SLIDE_MOVE_SECONDS,
  SLIDE_TEXT_MAX_FONT_SIZE,
  slideMoveFrame,
  slideOf,
  slideRefs,
  slideTextFontSize,
  slideTextScene,
  slideWrapChars,
} from "./slides.ts";
export type { SlideRef } from "./slides.ts";
export { START, progress, rows, status, withEngine, withVideos, withVoice } from "./splash.ts";
export type { EnginePhase, Row, SplashState, VoicePhase } from "./splash.ts";
export { fill, plural, uiStrings } from "./ui-catalog/index.ts";
export type { UiStrings } from "./ui-catalog/index.ts";
export type {
  BuildCapability,
  BuildLike,
  BuildState,
  Measure,
  VoicePace,
  BuildWatcher,
  BuiltChapter,
  Cue,
  Listing,
  MusicCapability,
  MusicLike,
  Pauses,
  Place,
  PlayedVideo,
  PlayerTheme,
  Series,
  TimelineChapter,
  Tuning,
  Video,
  VoiceCapability,
  VoiceLike,
} from "./video-types.ts";
export {
  VIEWS,
  appPages,
  chapterLabel,
  chapterNumber,
  escapeHtml,
  markdownHref,
  seriesHref,
  videoFileHref,
  viewLabel,
  viewOf,
  viewTitle,
  viewsOf,
} from "./views.ts";
export type { ViewName } from "./views.ts";

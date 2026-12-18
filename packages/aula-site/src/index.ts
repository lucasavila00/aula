// aula-site: the data of a site (the site list) and the views of a video (markdown, slides).
export { chapterCount, listedVideos, nextOf, nextSeries, shownAt, titleOf } from "./library.ts";
export type { Shown } from "./library.ts";
export { PAGE_DATA_ID } from "./site.ts";
export type { SiteListJson } from "./site.ts";
export type { SiteList } from "aula-engine";
export { SLIDE_MOVE_SECONDS, slideMoveFrame, slideOf, slideRefs, slideTextScene } from "./slides.ts";
export type { SlideRef } from "./slides.ts";
export type {
  BuildLike,
  BuildState,
  BuildWatcher,
  BuiltChapter,
  Cue,
  Listing,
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
export { VIEWS, chapterLabel, chapterNumber, VIDEO_PAGE_MARK, viewLabel, viewOf, viewTitle, viewsOf } from "./views.ts";
export type { ViewName } from "aula-engine";

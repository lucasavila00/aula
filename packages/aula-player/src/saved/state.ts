// What the player shows of the watched video: the state that the paint worker posts after each change (host.ts).

import type { CaptionBlock, Time, TimedVideo, VideoChapter, VideoPiece } from "aula-engine";
import type { ClipTimes } from "aula-engine/contract";
import type { NarrationLanguage, Theme } from "@beff/aula";

import type { Span } from "../ready.ts";

/** A piece of the sound of the video, at the speed and the rate of the player. The pieces follow each other with no gap. */
export interface HeardPiece extends VideoPiece {
  /** The part of the video that it plays, in seconds. */
  part: Span;
}

/** One chapter of the player's timeline: the title card or a chapter. */
export interface TimelineChapter {
  title: string;
  /** Its start, in video seconds. */
  start: number;
}

/** A place in the video: a chapter and the seconds from its start. */
export interface Place {
  chapter: number;
  seconds: number;
}

/** A chapter whose scene is loaded. */
export interface LoadedChapter {
  /** The number of its scene, which stays in the paint worker: another scene has another number. */
  scene: number;
  /** The size of the frame of the scene in pixels: the page has no sampler, and takes the aspect
   * ratio of its picture from this. */
  width: number;
  height: number;
  /** The background of the theme, around the clips of its `embed` items. */
  background: string;
  /** True for a scene of the voice before a change: the player shows it, and waits. */
  stale: boolean;
}

/** A caption block that the player reads: the page has the times of a block, and not its frames. */
export type PlayedCaption = Omit<CaptionBlock, "from" | "to">;

/** The timeline of the video: the start and the end of each chapter, of its cues and of its clips, and its caption
 * blocks. The page asks the render task for a time, not a frame. */
export interface PlayedVideo extends Omit<TimedVideo, "chapters"> {
  chapters: (Omit<VideoChapter, "captions" | "clips" | "frames"> & {
    clips: PlayedClip[];
    captions: PlayedCaption[];
  })[];
}

/** A clip of an `embed`, with its times on the timeline of the video. */
export interface PlayedClip extends Omit<ClipTimes, "start" | "end"> {
  start: Time;
  end: Time;
}

/** Whether `clip` shows a picture: a video, or a sound with its own picture. */
export const hasPicture = (clip: PlayedClip): boolean => clip.kind === "video" || clip.image != null;

/** The fields of a theme that give the video's value of a setting of the player (#1158), and the text of the notice of
 * the video, null for none: the page shows it, and a clip stops above its band. */
interface PlayerTheme {
  /** The language of the narration of the video (#1429): the project's `aula.json` language. */
  language: NarrationLanguage;
  captions: Theme["captions"];
  notice: string | null | undefined;
}

/** The state of the watched video. */
export interface VideoState {
  /** True while a request, a sentence or a piece of the sound is in work. */
  working: boolean;
  /** The position that the paint worker knows. When the work ends (`working` false), `BUFFER` seconds after it are
   * ready: else the player waits there with no end. */
  place: Place;
  video: PlayedVideo;
  /** The chapters, with their start seconds: the titles, and the starts of `video`. */
  timeline: TimelineChapter[];
  /** The end of `video`, in seconds. */
  duration: number;
  /** The voice that speaks the video, "" before its times came: the Info dialog of the player names it. */
  voice: string;
  /** The speed of the player that `pieces` are at. */
  speed: number;
  /** Null before the times of the video came. */
  theme: PlayerTheme | null | undefined;
  /** The text of each paragraph of each chapter, by index (the title card first, with none). The article of the app
   * shows them (#1283). */
  paragraphs: string[][];
  /** The text of the video as Markdown: the article view shows it (`#markdown`). Empty before the times came. */
  markdown: string;
  /** Each chapter whose scene is loaded, by index. */
  chapters: (LoadedChapter | undefined | null)[];
  /** The number of the scene of its thumbnail (as `LoadedChapter.scene`), when it and the times of the video are loaded. */
  thumbnail: number | null | undefined;
  /** The sound around the position that is made, in order. */
  pieces: HeardPiece[];
}

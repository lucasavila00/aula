// The messages between the page and the videos in its paint worker (host.ts), on the port that the task `open` gets.
// The page has the DOM, the settings and the sound output. Both sides are aula's code, in the same run: the messages are read as
// their types.

import type { ParagraphTimes, SavedScene } from "aula-contract";
import type { BedMix } from "aula-engine";

import type { PageVideo } from "../page-start.ts";
import type { HeardPiece, Place, VideoState } from "./state.ts";

/** Page to paint worker. */
export type ToVideos =
  /** The page has one more video. */
  | { kind: "add"; video: PageVideo }
  /** Watch video `name`: its states come back with `watch`, the number of this watch. */
  | { kind: "watch"; watch: number; name: string }
  | { kind: "seek"; name: string; place: Place }
  /** The video plays the voice `voice`, with the player at `place`. */
  | { kind: "voice"; voice: string; place: Place }
  /** The rate of the player's sound (its first play): each piece of the sound is at it. */
  | { kind: "rate"; rate: number }
  /** The speed of the player (#1151). */
  | { kind: "speed"; speed: number }
  /** The mix of the music of the viewer (#1115). */
  | { kind: "mix"; mix: BedMix }
  /** The still of paragraph `paragraph` of chapter `chapter` (0: the first chapter after the title card) of
   * video `name`, for its article (#1265): it comes back with `stilled` and this `id`. */
  | { kind: "still"; id: number; name: string; chapter: number; paragraph: number }
  /** The slides of timeline chapter `chapter` (0: the title card) of video `name`, for its
   * slides page (#1262): they come back with `slided` and this `id`. `key` names this chapter's
   * scene in the render task (`slideChapterKey`), which gets the scene and the scene of the texts
   * under it (#1324): the page carries no bytes of a chapter. */
  | { kind: "slides"; id: number; name: string; chapter: number; key: string }
  /** The thumbnail `thumbnail` of the next video, whose files are in the folder `files`, `width` pixels wide: it comes back
   * with `pictured` and this `id`. */
  | { kind: "picture"; id: number; files: string; thumbnail: SavedScene; width: number };

/** The thumbnail of the next video: its picture, which the page gets, and its background, with parts from 0 to 1. */
export interface NextPicture {
  picture: ImageBitmap;
  background: readonly number[];
}

/** The still of a paragraph for the article: a PNG, and its alt text (the notes of its `show` items, or empty). */
export interface ParagraphStill {
  picture: Blob;
  alt: string;
}

/** The key of timeline chapter `chapter` of video `name` (#1324): the
 * name of its scene and of the scene of its texts in the render task. One key is made in one place:
 * the page makes it (`slides.ts`), the videos (host.ts) send the chapter's bytes under it to the
 * render task, and the page's small `show` messages name it (`render/protocol.ts`). */
export const slideChapterKey = (name: string, chapter: number): string => JSON.stringify([name, chapter]);

/** What the slides page shows of a chapter, without its bytes: the key of its scene in the
 * render task, the second of its card (the title or chapter slide) and its paragraphs. The title card (chapter 0) has
 * no paragraph. */
export interface ChapterSlidesMeta {
  key: string;
  cardSeconds: number;
  paragraphs: readonly ParagraphTimes[];
}

/** The state of the video without its pieces: they come apart, only when they change. */
type StateMessage = Omit<VideoState, "pieces">;

/** Paint worker to page. */
export type FromVideos =
  /** The new state of watch `watch`. Each piece goes one time, transferred. */
  | {
      kind: "state";
      watch: number;
      state: StateMessage;
      /** The pieces of the sound, in order: a new one (transferred), or the index of one that the page has. */
      pieces: (HeardPiece | number)[];
    }
  /** The still of the request `id`. */
  | { kind: "stilled"; id: number; still: ParagraphStill }
  /** The slides of the request `id`: only what the page shows (`ChapterSlidesMeta`). */
  | { kind: "slided"; id: number; slides: ChapterSlidesMeta }
  /** The picture of the request `id`, transferred. Null: its scene did not load. */
  | { kind: "pictured"; id: number; next: NextPicture | null | undefined };

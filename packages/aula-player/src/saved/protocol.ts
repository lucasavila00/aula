// The messages between the page and the videos in its paint worker (host.ts), on the port that the task `open` gets.
// The page has the DOM, the settings and Web Audio. Both sides are aula's code, in the same run: the messages are read as
// their types.

import type { SceneFile } from "aula-engine";
import type { MusicMix } from "aula-music";

import type { HeardPiece, LoadedChapter, Place, VideoState } from "./state.ts";

/** Page to paint worker. */
export type ToVideos =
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
  | { kind: "mix"; mix: MusicMix }
  /** The stills of chapter `chapter` (0: the first chapter after the title card) of video `name`,
   * for its article (#1265): they come back with `stilled` and this `id`. */
  | { kind: "stills"; id: number; name: string; chapter: number }
  /** The slides of timeline chapter `chapter` (0: the title card) of video `name`, for its
   * slides page (#1262): they come back with `slided` and this `id`. `key` names this chapter's
   * scene in the render task (`slideChapterKey`), which gets the scene and the scene of the texts
   * under it (#1324): the page carries no bytes of a chapter. */
  | { kind: "slides"; id: number; name: string; chapter: number; key: string }
  /** The thumbnail of video `name` (ADR 16): it comes back with `thumbnailed` and this `id`. */
  | { kind: "thumbnail"; id: number; name: string };

/** What the article needs to paint the stills of a chapter: its scene, and for each paragraph the frame of its still and
 * its alt text (the notes of its `show` items). */
export interface ChapterStills {
  scene: SceneFile;
  frames: number[];
  alts: string[];
}

/** The key of timeline chapter `chapter` of video `name` (#1324): the
 * name of its scene and of the scene of its texts in the render task. One key is made in one place:
 * the page makes it (`slides.ts`), the videos (host.ts) send the chapter's bytes under it to the
 * render task, and the page's small `show` messages name it (`render/protocol.ts`). */
export const slideChapterKey = (name: string, chapter: number): string => JSON.stringify([name, chapter]);

/** What the slides page shows of a chapter, without its bytes: the key of its scene in the
 * render task; the frame of its card (the title or chapter slide) and of each paragraph's
 * slide; the window of each paragraph; the alt
 * text of each paragraph (the notes of its `show` items); whether each paragraph has an `embed`;
 * and the frame of each paragraph in the scene of the texts of the chapter (`slideTextFrame` of aula-project). The title card (chapter 0) has only
 * its card frame. */
export interface ChapterSlidesMeta {
  key: string;
  cardFrame: number;
  frames: number[];
  windows: [number, number][];
  alts: string[];
  embeds: boolean[];
  textFrames: number[];
}

/** The state of the video without its chapters and its pieces: they come apart, only when they change. */
type StateMessage = Omit<VideoState, "chapters" | "pieces">;

/** A new state of a chapter as it goes to the page. */
export interface ChapterMessage extends Omit<LoadedChapter, "scene"> {
  /** A new scene (transferred); null: the page keeps the scene that it has. */
  scene: SceneFile | null | undefined;
}

/** Paint worker to page. */
export type FromVideos =
  /** The new state of watch `watch`: its `count` chapters, and each chapter that
   * changed by its index (undefined: not loaded). Each scene and each piece goes one time, transferred. */
  | {
      kind: "state";
      watch: number;
      state: StateMessage;
      count: number;
      /** The pieces of the sound, in order: a new one (transferred), or the index of one that the page has. */
      pieces: (HeardPiece | number)[];
      chapters: [number, ChapterMessage | undefined | null][];
    }
  /** The stills of the request `id` (transferred): null when the chapter has no paragraph. */
  | { kind: "stilled"; id: number; stills: ChapterStills | null | undefined }
  /** The slides of the request `id`: only what the page shows (`ChapterSlidesMeta`). */
  | { kind: "slided"; id: number; slides: ChapterSlidesMeta }
  /** The scene of the thumbnail of the request `id` (transferred). */
  | { kind: "thumbnailed"; id: number; scene: SceneFile };

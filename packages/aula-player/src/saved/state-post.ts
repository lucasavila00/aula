// The states of the watched video as they go to the page (`FromVideos`): each scene and each piece of the sound goes one
// time.

import { copyScene } from "aula-engine";

import { transferables } from "../workers/transfer.ts";
import type { ChapterMessage, FromVideos } from "./protocol.ts";
import type { HeardPiece, LoadedChapter, VideoState } from "./state.ts";

/** What posts the states of a watch. */
export interface StatePost {
  /** The page watches a video from now: it has no chapter and no piece of it. */
  start(): void;
  /** Posts `state` for watch `watch`. */
  send(watch: number, state: VideoState): void;
}

/** The states that go to the page through `post`, with only what changed: the samples of a piece and the bytes of a
 * scene are copied and transferred, so the page does not copy them on its thread. */
export function statePost(post: (message: FromVideos, transfer: Transferable[]) => void): StatePost {
  /** The chapters that the page has of the current watch. */
  let sent: readonly (LoadedChapter | undefined | null)[] = [];
  /** The pieces of the sound that the page has. */
  let sentPieces: ReadonlySet<HeardPiece> = new Set();
  return {
    start: () => {
      sent = [];
      sentPieces = new Set();
    },
    send: (watch, { chapters, pieces, ...state }) => {
      const changed: [number, ChapterMessage | undefined | null][] = [];
      const transfer: Transferable[] = [];
      for (let index = 0; index < chapters.length; index++) {
        const chapter = chapters[index];
        const old = sent[index];
        if (chapter === old) continue;
        if (chapter == null) {
          changed.push([index, undefined]);
          continue;
        }
        const scene = chapter.scene === old?.scene ? null : copyScene(chapter.scene);
        if (scene != null) transfer.push(...transferables(scene));
        changed.push([index, { ...chapter, scene }]);
      }
      sent = chapters;
      const heard = pieces.map((piece) => {
        if (sentPieces.has(piece)) return piece.index;
        const samples = piece.samples.slice();
        transfer.push(samples.buffer);
        return { ...piece, samples };
      });
      sentPieces = new Set(pieces);
      post({ kind: "state", watch, state, count: chapters.length, pieces: heard, chapters: changed }, transfer);
    },
  };
}

// The states of the watched video as they go to the page (`FromVideos`): each piece of the sound goes one time.

import type { FromVideos } from "./protocol.ts";
import type { HeardPiece, VideoState } from "./state.ts";

/** What posts the states of a watch. */
export interface StatePost {
  /** The page watches a video from now: it has no piece of its sound. */
  start(): void;
  /** Posts `state` for watch `watch`. */
  send(watch: number, state: VideoState): void;
}

/** The states that go to the page through `post`. The samples of a new piece are copied and transferred, so the page
 * does not copy them on its thread. */
export function statePost(post: (message: FromVideos, transfer: Transferable[]) => void): StatePost {
  /** The pieces of the sound that the page has. */
  let sent: ReadonlySet<HeardPiece> = new Set();
  return {
    start: () => {
      sent = new Set();
    },
    send: (watch, { pieces, ...state }) => {
      const transfer: Transferable[] = [];
      const heard = pieces.map((piece) => {
        if (sent.has(piece)) return piece.index;
        const samples = piece.samples.slice();
        transfer.push(samples.buffer);
        return { ...piece, samples };
      });
      sent = new Set(pieces);
      post({ kind: "state", watch, state, pieces: heard }, transfer);
    },
  };
}

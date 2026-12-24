// The states of a build as they go to the page (`FromBuild`): each scene, each audio and each piece of a sound goes one
// time. The build of a dynamic page (host.ts) and the saved video of a prebuilt page (saved/host.ts) post them.

import { copyScene } from "aula-engine";
import type { BuildState, BuiltChapter, HeardPiece } from "aula-project";

import { transferables } from "../pool/transfer.ts";
import type { ChapterMessage, FromBuild, ShownDiagnostic } from "./protocol.ts";

/** What posts the states of a watch. */
export interface StatePost {
  /** The page watches a video from now: it has no chapter and no piece of it. */
  start(): void;
  /** Posts `state` for watch `watch`. `errors` are its errors with their texts. */
  send(watch: number, state: BuildState, errors: ShownDiagnostic[]): void;
}

/** The states that go to the page through `post`, with only what changed: the samples of an audio and the bytes of a
 * scene are copied and transferred, so the page does not copy them on its thread. */
export function statePost(post: (message: FromBuild, transfer: Transferable[]) => void): StatePost {
  /** The chapters that the page has of the current watch. */
  let sent: (BuiltChapter | undefined | null)[] = [];
  /** The pieces of a final sound that the page has. */
  let sentPieces: ReadonlySet<HeardPiece> = new Set();
  return {
    start: () => {
      sent = [];
      sentPieces = new Set();
    },
    // Timing warnings do not go: `aula check` and `aula preview` print them.
    send: (watch, { chapters, pieces, warnings: _warnings, errors: _errors, ...state }, errors) => {
      const changed: [number, ChapterMessage | undefined | null][] = [];
      const transfer: Transferable[] = [];
      for (let index = 0; index < chapters.length; index++) {
        const chapter = chapters[index];
        const old = sent[index];
        if (chapter === old) continue;
        if (!chapter) {
          changed.push([index, undefined]);
          continue;
        }
        const { scene, sound, ...rest } = chapter;
        // A chapter with only a new audio has the same scene.
        let bytes: ChapterMessage["scene"] = null;
        if (!old || scene !== old.scene) {
          bytes = copyScene(scene);
          transfer.push(...transferables(bytes));
        }
        let samples: ChapterMessage["sound"] = undefined;
        if (sound && old && sound === old.sound) samples = "kept";
        else if (sound) {
          samples = sound.slice();
          transfer.push(samples.buffer);
        }
        changed.push([index, { ...rest, scene: bytes, sound: samples }]);
      }
      sent = chapters;
      const heard = pieces?.map((piece) => {
        if (sentPieces.has(piece)) return piece.index;
        const samples = piece.samples.slice();
        transfer.push(samples.buffer);
        return { ...piece, samples };
      });
      sentPieces = new Set(pieces);
      post(
        {
          kind: "state",
          watch,
          state: { ...state, errors },
          count: chapters.length,
          pieces: heard,
          chapters: changed,
        },
        transfer,
      );
    },
  };
}

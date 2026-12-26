// What the page sends to the processor of the sound (worklet.ts, #851): the pieces of the sound of the video
// (`VideoState.pieces`), and the limit (the end of the ready part).
//
// The pieces are at the speed of the state (#1151): at speed `k` a piece is `1 / k` as long, and a
// sample of the timeline is `k / rate` video seconds.
//
// A change that can touch a sample that the processor can play (between the position and the
// limit) starts a new generation of the timeline: another speed, another voice that moves the timeline (`shift`), or
// another piece under the position. The page
// sends all the pieces of the new generation, and the processor cross-fades to it at its
// position. A new generation is always safe; it costs a copy of the samples.

import type { VideoPiece } from "aula-engine";

import type { AudioLike } from "./capabilities.ts";
import type { HeardPiece } from "./saved/state.ts";

/** The feed of the processor. */
export interface Feed {
  /** Sends what changed: the pieces of the sound, by index, at speed `speed` (the speed of
   * the state), and the limit `limit` (video seconds). `from` is the position: a change
   * between it and the limit that the processor has starts a new generation. */
  sync(wanted: ReadonlyMap<number, HeardPiece>, speed: number, from: number, limit: number): void;
  /** The timeline moved by `by` seconds at the position: the next sync starts a new generation,
   * whose position is `by` seconds after the position of the generation before it. */
  shift(by: number): void;
  /** A new video: the next sync starts a new generation with only its pieces. */
  reset(): void;
  /** The seconds to add to a position of generation `generation` to get the position on the
   * timeline of the page now. */
  offset(generation: number): number;
}

/** A copy of a piece, which goes to the processor. */
const copy = ({ index, start, samples }: HeardPiece): VideoPiece => ({ index, start, samples: samples.slice() });

export function feed(audio: AudioLike): Feed {
  let generation = 0;
  /** The sum of the shifts up to each generation. */
  const shifts = new Map<number, number>([[0, 0]]);
  let sent: ReadonlyMap<number, HeardPiece> = new Map();
  /** The speed of the generation that the processor has. */
  let pace = 1;
  /** The shift of the next generation, and whether the next sync must start one. */
  let shift = 0;
  let fresh = true;
  /** The limit that the processor has. */
  let limit = 0;
  const total = (at: number): number => shifts.get(at) ?? 0;
  return {
    sync: (wanted, speed, from, next) => {
      // The processor plays the samples as they are: the paint worker made them at its rate.
      const rate = audio.rate();
      let renew = fresh || shift !== 0 || speed !== pace;
      const changed: HeardPiece[] = [];
      for (const [index, want] of wanted) {
        const old = sent.get(index);
        if (old && old.start !== want.start) renew = true;
        if (old?.samples === want.samples) continue;
        const start = (want.start * speed) / rate;
        const end = ((want.start + want.samples.length) * speed) / rate;
        // A sample that the processor can play changes.
        if (end > from && start < limit) renew = true;
        changed.push(want);
      }
      const drop = [...sent.keys()].filter((index) => !wanted.has(index));
      if (renew) {
        const pieces = [...wanted.values()].map(copy);
        shifts.set(generation + 1, total(generation) + shift);
        generation++;
        audio.send(
          { kind: "audio", generation, rate, speed, shift, pieces, drop: [], limit: next },
          pieces.map(({ samples }) => samples.buffer),
        );
        shift = 0;
        fresh = false;
        pace = speed;
      } else if (changed.length > 0 || drop.length > 0 || next !== limit) {
        const pieces = changed.map(copy);
        audio.send(
          { kind: "audio", generation, rate, speed, shift: 0, pieces, drop, limit: next },
          pieces.map(({ samples }) => samples.buffer),
        );
      }
      sent = wanted;
      limit = next;
    },
    shift: (by) => {
      shift += by;
    },
    reset: () => {
      fresh = true;
      shift = 0;
    },
    offset: (at) => total(generation) - total(at),
  };
}

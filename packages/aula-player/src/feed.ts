// The sound of the video on the sound output (@beff/aula-voice, #851): the pieces of the sound (`VideoState.pieces`), the
// limit (the end of the ready part), and the place where the output plays.
//
// The output counts samples, and the player counts video seconds: this file changes the one into the other. The pieces are at
// the speed of the state (#1151): at speed `k` a piece is `1 / k` as long, and a sample of the sound is `k / rate` video
// seconds.
//
// A change that can touch a sample that the output can play (between the position and the
// limit) starts a new generation of the sound: another speed, another voice that moves the timeline (`shift`), or
// another piece under the position. The page
// sends all the pieces of the new generation, and the output cross-fades to it at its
// place. A new generation is always safe; it costs a copy of the samples.

import type { SoundOutput, SoundPiece } from "@beff/aula-voice/prepared";
import { fault } from "aula-engine";

import type { HeardPiece } from "./saved/state.ts";

/** Where the output plays, in video seconds of the timeline of the page now. A sample of it is `speed / rate` seconds. */
interface Heard {
  at: number;
  speed: number;
}

/** The feed of the output. */
export interface Feed {
  /** Sends what changed: the pieces of the sound, by index, at speed `speed` (the speed of
   * the state), and the limit `limit` (video seconds). `from` is the position: a change
   * between it and the limit that the output has starts a new generation. */
  sync(wanted: ReadonlyMap<number, HeardPiece>, speed: number, from: number, limit: number): void;
  /** The timeline moved by `by` seconds at the position: the next sync starts a new generation,
   * whose position is `by` seconds after the position of the generation before it. */
  shift(by: number): void;
  /** A new video: the next sync starts a new generation with only its pieces. */
  reset(): void;
  /** Plays from `at`, with the limit `limit` (video seconds of the last sync). Command `id`. */
  play(command: { id: number; at: number; limit: number }): void;
  /** Where the output plays, from a message of it: sample `at` of generation `generation`. */
  heard(message: { generation: number; at: number }): Heard;
}

/** A copy of a piece, which goes to the output. */
const copy = ({ index, start, samples }: HeardPiece): SoundPiece => ({ index, start, samples: samples.slice() });

/** A generation of the sound: its speed, the sum of the shifts of the timeline up to it, and the last limit of it that the
 * output got (video seconds). */
interface Generation {
  readonly speed: number;
  readonly shifts: number;
  limit: number;
}

export function feed(audio: SoundOutput): Feed {
  let generation = 0;
  /** Each generation. The output starts with generation 0, which has no sound. */
  const generations: Generation[] = [{ speed: 1, shifts: 0, limit: 0 }];
  const of = (at: number): Generation =>
    generations[at] ?? fault(`the sound has no generation ${String(at)}`, "report it");
  /** The samples of a video second at speed `speed`. The output plays the samples as they are: the paint worker made them
   * at its rate. */
  const perSecond = (speed: number): number => audio.rate() / speed;
  let sent: ReadonlyMap<number, HeardPiece> = new Map();
  /** The shift of the next generation, and whether the next sync must start one. */
  let shift = 0;
  let fresh = true;
  return {
    sync: (wanted, speed, from, next) => {
      if (!(speed > 0)) fault(`the speed of the sound is ${String(speed)}`, "report it");
      const rate = audio.rate();
      const old = of(generation);
      let renew = fresh || shift !== 0 || speed !== old.speed;
      const changed: HeardPiece[] = [];
      for (const [index, want] of wanted) {
        const before = sent.get(index);
        if (before && before.start !== want.start) renew = true;
        if (before?.samples === want.samples) continue;
        const start = (want.start * speed) / rate;
        const end = ((want.start + want.samples.length) * speed) / rate;
        // A sample that the output can play changes.
        if (end > from && start < old.limit) renew = true;
        changed.push(want);
      }
      const drop = [...sent.keys()].filter((index) => !wanted.has(index));
      const last = Math.round(next * perSecond(speed));
      if (renew) {
        generations.push({ speed, shifts: old.shifts + shift, limit: next });
        generation++;
        audio.send({
          kind: "audio",
          generation,
          rate,
          pieces: [...wanted.values()].map(copy),
          drop: [],
          limit: last,
          // The same video second, `shift` seconds later, at the new speed.
          from: { scale: old.speed / speed, shift: shift * perSecond(speed) },
        });
        shift = 0;
        fresh = false;
      } else if (changed.length > 0 || drop.length > 0 || next !== old.limit) {
        audio.send({ kind: "audio", generation, rate, pieces: changed.map(copy), drop, limit: last });
        old.limit = next;
      }
      sent = wanted;
    },
    shift: (by) => {
      shift += by;
    },
    reset: () => {
      fresh = true;
      shift = 0;
    },
    play: ({ id, at, limit }) => {
      const now = of(generation);
      now.limit = limit;
      const samples = perSecond(now.speed);
      audio.send({ kind: "play", id, at: Math.round(at * samples), limit: Math.round(limit * samples) });
    },
    heard: ({ generation: from, at }) => {
      const { speed, shifts, limit } = of(from);
      const samples = perSecond(speed);
      // At the limit: there exactly. The place of a sample is up to half a sample before or after it.
      const seconds = at === Math.round(limit * samples) ? limit : at / samples;
      return { at: seconds + of(generation).shifts - shifts, speed };
    },
  };
}

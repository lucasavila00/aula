// What the page sends to the processor of the sound (worklet.ts, #851): the audio of each chapter
// of the build, and the limit (the end of the ready part).
//
// With a prebuilt voice, each piece of the final sound (`BuildState.pieces`) goes as a chapter here: the processor adds
// sounds, and it knows no chapter.
//
// The audio of a chapter is the engine's mix (crates/aula-stage/src/mix.rs). When a cue is
// spoken, the build gives a new mix of its chapter: the same samples up to the place of the new
// sound. The page sends only the samples from the first one that differs on. The processor never
// plays a sample at or after the limit, and a new spoken cue is at or after the limit: so these
// samples change nothing that the processor can play.
//
// The mix is at the speed of the build's state (#1151): at speed `k` it is `1 / k` as long, and a
// sample of the timeline is `k / rate` video seconds. The stretch of a new cue can change the
// samples a little before the cue (the frame before it searches into it) and after it (the frames
// after it follow its new places), so the page finds the changed samples by a comparison. A new
// speed starts a new generation.
//
// A change that can touch a sample that the processor can play (between the position and the
// limit) starts a new generation of the timeline: a new setting, a chapter before the position that
// moves the timeline (`shift`), or the tail of a chapter that comes under the position. The page
// sends all the chapters of the new generation, and the processor cross-fades to it at its
// position. A new generation is always safe; it costs a copy of the samples.

import type { BuiltChapter } from "aula-project";

import type { AudioLike } from "./capabilities.ts";
import type { Patch } from "./worklet.ts";

/** A sound of the build: the audio of a chapter, or a piece of the final sound of a prebuilt voice. Its first sample is
 * sample `start` of the video. */
export interface Sound {
  start: number;
  samples: Float32Array<ArrayBuffer>;
}

/** The sounds of `chapters` (the build's chapters, by index), each from its sample `starts[index]` of the sound
 * (`BuildState.soundStarts`), for a player at `rate` samples a second. */
export function chapterSounds(
  starts: readonly number[],
  chapters: readonly (BuiltChapter | undefined | null)[],
  rate: number,
): Map<number, Sound> {
  const sounds = new Map<number, Sound>();
  for (const [index, source] of chapters.entries()) {
    const samples = source?.sound;
    if (!source || !samples) continue;
    if (source.soundRate !== rate) {
      throw new Error(
        `The sound of chapter ${String(index + 1)} has ${String(source.soundRate)} samples a second, and the player plays ${String(rate)}.`,
      );
    }
    sounds.set(index, { samples, start: starts[index] ?? 0 });
  }
  return sounds;
}

/** The samples of `now` (the sound of a chapter) that differ from the samples of `old` (the sound
 * of the same chapter that the processor has): from the first one that differs to the last one.
 * All of the chapter when the sounds do not have the same length. Empty (`from` = `to`) when
 * every sample is the same. */
function changed(old: Float32Array, now: Float32Array): { from: number; to: number } {
  if (old.length !== now.length) return { from: 0, to: now.length };
  let from = 0;
  while (from < now.length && old[from] === now[from]) from++;
  let to = now.length;
  while (to > from && old[to - 1] === now[to - 1]) to--;
  return { from, to };
}

/** The feed of the processor. */
export interface Feed {
  /** Sends what changed: the sounds of the build, by index, at speed `speed` (the speed of
   * the build's state), and the limit `limit` (video seconds). `from` is the position: a change
   * between it and the limit that the processor has starts a new generation. */
  sync(wanted: ReadonlyMap<number, Sound>, speed: number, from: number, limit: number): void;
  /** The timeline moved by `by` seconds at the position: the next sync starts a new generation,
   * whose position is `by` seconds after the position of the generation before it. */
  shift(by: number): void;
  /** A new video: the next sync starts a new generation with only its chapters. */
  reset(): void;
  /** The seconds to add to a position of generation `generation` to get the position on the
   * timeline of the page now. */
  offset(generation: number): number;
}

export function feed(audio: AudioLike): Feed {
  let generation = 0;
  /** The sum of the shifts up to each generation. */
  const shifts = new Map<number, number>([[0, 0]]);
  let sent: ReadonlyMap<number, Sound> = new Map();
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
      // The processor plays the samples as they are: the build mixed them at the rate of the sound.
      const rate = audio.rate();
      let renew = fresh || shift !== 0 || speed !== pace;
      const patches: { index: number; from: number }[] = [];
      for (const [index, want] of wanted) {
        const old = sent.get(index);
        if (old && old.start !== want.start) renew = true;
        if (old?.samples === want.samples) continue;
        const region = old ? changed(old.samples, want.samples) : { from: 0, to: want.samples.length };
        if (region.from === region.to) continue;
        const start = ((want.start + region.from) * speed) / rate;
        const end = ((want.start + region.to) * speed) / rate;
        // A sample that the processor can play changes.
        if (end > from && start < limit) renew = true;
        patches.push({ index, from: old ? region.from : 0 });
      }
      const drop = [...sent.keys()].filter((index) => !wanted.has(index));
      if (renew) {
        const chapters: Patch[] = [...wanted].map(([index, want]) => ({
          index,
          start: want.start,
          from: 0,
          samples: want.samples.slice(),
        }));
        shifts.set(generation + 1, total(generation) + shift);
        generation++;
        audio.send(
          { kind: "audio", generation, rate, speed, shift, chapters, drop: [], limit: next },
          chapters.map((c) => c.samples.buffer),
        );
        shift = 0;
        fresh = false;
        pace = speed;
      } else if (patches.length > 0 || drop.length > 0 || next !== limit) {
        const chapters: Patch[] = patches.map(({ index, from: at }) => {
          const want = wanted.get(index);
          if (!want) throw new Error(`no audio of chapter ${String(index)}`);
          return { index, start: want.start, from: at, samples: want.samples.slice(at) };
        });
        audio.send(
          { kind: "audio", generation, rate, speed, shift: 0, chapters, drop, limit: next },
          chapters.map((c) => c.samples.buffer),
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

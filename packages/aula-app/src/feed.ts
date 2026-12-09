// What the page sends to the processor of the sound (worklet.ts, #851): the audio of each chapter
// of the build, and the limit (the end of the ready part).
//
// The audio of a chapter is the engine's mix (crates/aula-engine/src/mix.rs). When a cue is
// spoken, the build gives a new mix of its chapter: the same samples up to the place of the new
// sound. The page sends only the samples from that place on. The processor never plays a sample
// at or after the limit, and a new spoken cue is at or after the limit: so these samples change
// nothing that the processor can play.
//
// A change that can touch a sample that the processor can play (between the position and the
// limit) starts a new generation of the timeline: an edit, a chapter before the position that
// moves the timeline (`shift`), or the tail of a chapter that comes under the position. The page
// sends all the chapters of the new generation, and the processor cross-fades to it at its
// position. A new generation is always safe; it costs a copy of the samples.

import type { BuiltChapter, TimelineChapter } from "@beff/aula-video";

import type { AudioLike } from "./capabilities.ts";
import type { Patch } from "./worklet.ts";

/** A chapter that the processor has: the build's chapter, and its first sample on the video. */
interface Sent {
  source: BuiltChapter;
  start: number;
}

/** A chapter that the processor must have: one with audio. */
interface Wanted extends Sent {
  samples: Float32Array<ArrayBuffer>;
}

/** The samples of the sound of chapter `now` that can differ from the samples of `old`: from the
 * first new spoken cue to the end of the last one. The mix does not change the samples outside the
 * new sounds (also at another rate: crates/aula-engine/src/mix.rs). All of the chapter when the
 * cues are not the same cues (an edit), or when no cue is new. The places of the cues are at the
 * rate of the narration (`rate`), and the samples of the sound at `soundRate`. */
function changed(old: BuiltChapter | undefined, now: BuiltChapter, length: number): { from: number; to: number } {
  const all = { from: 0, to: length };
  if (!old) return all;
  if (old.cues.length !== now.cues.length) return all;
  let from = Infinity;
  let to = -Infinity;
  for (const [i, cue] of now.cues.entries()) {
    const before = old.cues[i];
    if (!before || before.at !== cue.at || before.length !== cue.length || (before.spoken && !cue.spoken)) return all;
    if (cue.spoken && !before.spoken) {
      from = Math.min(from, cue.at);
      to = Math.max(to, cue.at + cue.length);
    }
  }
  if (from === Infinity) return all;
  const scale = now.soundRate / now.rate;
  return { from: Math.floor(from * scale), to: Math.min(length, Math.ceil(to * scale)) };
}

/** The feed of the processor. */
export interface Feed {
  /** Sends what changed: the audio of `loaded` (the build's chapters, by index) on `timeline`,
   * and the limit `limit` (video seconds). `from` is the position: a change between it and the
   * limit that the processor has starts a new generation. */
  sync(
    timeline: readonly TimelineChapter[],
    loaded: readonly (BuiltChapter | undefined)[],
    from: number,
    limit: number,
  ): void;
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
  let sent = new Map<number, Sent>();
  /** The shift of the next generation, and whether the next sync must start one. */
  let shift = 0;
  let fresh = true;
  /** The limit that the processor has. */
  let limit = 0;
  const total = (at: number): number => shifts.get(at) ?? 0;
  return {
    sync: (timeline, loaded, from, next) => {
      const wanted = new Map<number, Wanted>();
      // The processor plays the samples as they are: the build mixed them at the rate of the sound.
      const rate = audio.rate();
      for (const [index, source] of loaded.entries()) {
        const samples = source?.sound;
        if (!source || !samples) continue;
        if (source.soundRate !== rate) {
          throw new Error(
            `The sound of chapter ${String(index + 1)} has ${String(source.soundRate)} samples a second, and the player plays ${String(rate)}.`,
          );
        }
        wanted.set(index, { source, samples, start: Math.round((timeline[index]?.start ?? 0) * rate) });
      }
      let renew = fresh || shift !== 0;
      const patches: { index: number; from: number }[] = [];
      for (const [index, want] of wanted) {
        const old = sent.get(index);
        if (old && old.start !== want.start) renew = true;
        if (old?.source.sound === want.samples) continue;
        const region = changed(old?.source, want.source, want.samples.length);
        const start = (want.start + region.from) / rate;
        const end = (want.start + region.to) / rate;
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
          { kind: "audio", generation, rate, shift, chapters, drop: [], limit: next },
          chapters.map((c) => c.samples.buffer),
        );
        shift = 0;
        fresh = false;
      } else if (patches.length > 0 || drop.length > 0 || next !== limit) {
        const chapters: Patch[] = patches.map(({ index, from: at }) => {
          const want = wanted.get(index);
          if (!want) throw new Error(`no audio of chapter ${String(index)}`);
          return { index, start: want.start, from: at, samples: want.samples.slice(at) };
        });
        audio.send(
          { kind: "audio", generation, rate, shift: 0, chapters, drop, limit: next },
          chapters.map((c) => c.samples.buffer),
        );
      }
      sent = new Map([...wanted].map(([index, { source, start }]) => [index, { source, start }]));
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

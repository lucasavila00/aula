// The narration of a chapter: the cues of one chapter of the engine's `narrationScript` (the
// title card, or a chapter's heading and paragraphs). Each cue is spoken alone. The engine's
// `chapterNarration` places each speech after the lead-in of its cue and before its pause; this
// module only copies the samples to the places that it gives.

import { chapterNarration, type Narration, type NarrationWait, type ScriptCue } from "@beff/aula/text";

import type { Speech } from "./kokoro.ts";
import type { Timing } from "./narrator.ts";

export type { ScriptCue };

/** The narration of a chapter, or of its first cues, and its audio samples. */
export interface NarratedChapter {
  samples: Float32Array<ArrayBuffer>;
  narration: Narration;
}

/** The narration of the first `speeches.length` cues of a chapter's `cues` (`speeches[i]`
 * speaks `cues[i]`), from sample 0. The first `k` cues give the start of the narration of all
 * cues: the same samples and the same cues. */
export function joinChapter(cues: readonly ScriptCue[], speeches: readonly Speech[]): NarratedChapter {
  let rate = 0;
  for (const [i, speech] of speeches.entries()) {
    if (!speech.samples.length || speech.samples.some((s) => !Number.isFinite(s))) {
      const text = cues[i]?.text.slice(0, 60) ?? "";
      throw new Error(`the narrator returned empty or invalid audio for ${JSON.stringify(text)}`);
    }
    if (rate !== 0 && speech.sampleRate !== rate) throw new Error("the narrator changed its sample rate");
    rate = speech.sampleRate;
  }
  const spoken = speeches.map((s) => ({
    samples: s.samples.length,
    words: s.words.map((w) => ({ text: w.text, char: w.char, start: w.start })),
  }));
  const narration = chapterNarration(cues, spoken, rate);
  const samples = new Float32Array(narration.endFrame);
  for (const [i, speech] of speeches.entries()) samples.set(speech.samples, narration.cues[i]?.speechStartFrame ?? 0);
  return { samples, narration };
}

/** The audio of a chapter with the waits of its drawing (`ChapterRun.waits`): before audio
 * sample `sample` of `samples`, `wait.samples` of silence, while a move that is longer than its
 * `say` ends. */
export function withWaits(
  samples: Float32Array<ArrayBuffer>,
  waits: readonly NarrationWait[],
): Float32Array<ArrayBuffer> {
  if (waits.length === 0) return samples;
  const out = new Float32Array(samples.length + waits.reduce((sum, w) => sum + w.samples, 0));
  let from = 0;
  let to = 0;
  for (const wait of waits.toSorted((a, b) => a.sample - b.sample)) {
    const at = Math.min(wait.sample, samples.length);
    out.set(samples.subarray(from, at), to);
    to += at - from + wait.samples;
    from = at;
  }
  out.set(samples.subarray(from), to);
  return out;
}

/** The narration of a chapter's `cues` on the clock of `timings` (`timings[i]` times
 * `cues[i]`), with no audio. */
export function timeChapter(cues: readonly ScriptCue[], timings: readonly Timing[]): Narration {
  const rate = timings[0]?.sampleRate ?? 0;
  if (timings.some((t) => t.sampleRate !== rate)) throw new Error("the narrator changed its sample rate");
  const spoken = timings.map((t) => ({
    samples: t.samples,
    words: t.words.map((w) => ({ text: w.text, char: w.char, start: w.start })),
  }));
  return chapterNarration(cues, spoken, rate);
}

// The narration of a chapter: the cues of one chapter of the engine's `narrationScript` (the
// title card, or a chapter's heading and paragraphs). Each cue is spoken alone. The engine's
// `chapterNarration` places each speech after the lead-in of its cue and before its pause; this
// module only copies the samples to the places that it gives.

import { chapterNarration, type Narration, type ScriptCue } from "@beff/aula/text";

import type { Speech } from "./kokoro.ts";
import type { Narrator, Timing } from "./narrator.ts";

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

/** The narration of a video's script: its audio, the chapters one after the other, at
 * `sampleRate`, and the narration of each chapter. */
export interface NarratedScript {
  samples: Float32Array<ArrayBuffer>;
  sampleRate: number;
  narrations: Narration[];
}

/** Narrates the script `chapters` (the cues of each chapter) with `narrator`, one cue at a time:
 * each cue is spoken alone, and `joinChapter` places it. `speaking` gets the number of each cue
 * (from 1), the number of cues and the cue, before its speech. */
export async function narrateScript(
  narrator: Pick<Narrator, "speak">,
  chapters: readonly (readonly ScriptCue[])[],
  speaking: (number: number, count: number, cue: ScriptCue) => void,
): Promise<NarratedScript> {
  const count = chapters.reduce((sum, c) => sum + c.length, 0);
  let spoken = 0;
  const narrated: NarratedChapter[] = [];
  for (const cues of chapters) {
    const speeches: Speech[] = [];
    for (const cue of cues) {
      spoken += 1;
      speaking(spoken, count, cue);
      speeches.push(await narrator.speak(cue.text, cue.speed));
    }
    narrated.push(joinChapter(cues, speeches));
  }
  const samples = new Float32Array(narrated.reduce((sum, c) => sum + c.samples.length, 0));
  let at = 0;
  for (const c of narrated) {
    samples.set(c.samples, at);
    at += c.samples.length;
  }
  const sampleRate = narrated.find((c) => c.narration.sampleRate > 0)?.narration.sampleRate ?? 0;
  if (sampleRate === 0) throw new Error("the script has no cues");
  return { samples, sampleRate, narrations: narrated.map((c) => c.narration) };
}

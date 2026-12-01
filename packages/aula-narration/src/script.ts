// The narration of a chapter: the cues of one chapter of the engine's `narrationScript` (the
// title card, or a chapter's heading and paragraphs). Each cue is spoken alone. The engine's
// `chapterNarration` places each speech after the lead-in of its cue and before its pause; this
// module only copies the samples to the places that it gives.

import { chapterNarration, type Narration, type ScriptCue } from "@beff/aula/text";

import type { Speech } from "./kokoro.ts";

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

/** Speaks `cues` (the cues of one chapter) one after the other with `speak`, then joins them
 * (`joinChapter`). `onCue(index)` is called before each cue is spoken. */
export async function narrateChapter(
  speak: (text: string, speed: number) => Promise<Speech>,
  cues: readonly ScriptCue[],
  onCue: (index: number) => void = () => undefined,
): Promise<NarratedChapter> {
  const speeches: Speech[] = [];
  for (const [i, cue] of cues.entries()) {
    if (!cue.text.trim()) throw new Error(`cue ${String(i)} (${cue.kind}) has no text`);
    onCue(i);
    speeches.push(await speak(cue.text, cue.speed));
  }
  return joinChapter(cues, speeches);
}

// The narration of a chapter: the cues of one chapter of the narration script (the
// title card, or a chapter's heading and paragraphs). Each sentence is spoken alone. The engine's
// `chapterNarration` places each speech after the pause of the cue before it, and the mixer puts
// the samples of each speech at its place on the timeline of the drawn chapter
// (`DrawnTimeline.cues`). No code here copies a sample.

import type { Capabilities } from "@beff/diy";
import {
  chapterNarration,
  type Narration,
  type RunStorageCapability,
  type ScriptCue,
} from "aula-engine";

import type { Speech, Timing } from "./cue.ts";

/** The narration of a chapter and the speech of each of its cues. */
export interface NarratedChapter {
  speeches: Speech[];
  narration: Narration;
}

/** The narration of a chapter's `cues` (`speeches[i]` speaks the words of `cues[i]`), from
 * sample 0. */
export function narratedChapter(
  capabilities: Capabilities<RunStorageCapability>,
  cues: readonly ScriptCue[],
  speeches: readonly Speech[],
): NarratedChapter {
  let rate = 0;
  for (const [i, speech] of speeches.entries()) {
    if (!speech.samples.length || speech.samples.some((s) => !Number.isFinite(s))) {
      const text = cues[i]?.text.slice(0, 60) ?? "";
      throw new Error(`the narrator returned empty or invalid audio for ${JSON.stringify(text)}`);
    }
    if (rate !== 0 && speech.sampleRate !== rate) throw new Error("the narrator changed its sample rate");
    rate = speech.sampleRate;
  }
  const spoken = speeches.map(({ samples, words, sentences }) => ({ samples: samples.length, words, sentences }));
  return { speeches: [...speeches], narration: chapterNarration(capabilities, cues, spoken, rate) };
}

/** The narration of a chapter's `cues` on the clock of `timings` (`timings[i]` times
 * `cues[i]`, at `sampleRate`), with no audio. A timing with no words (an estimate) gives no word times. */
export function timeChapter(
  capabilities: Capabilities<RunStorageCapability>,
  cues: readonly ScriptCue[],
  timings: readonly Timing[],
  sampleRate: number,
): Narration {
  return chapterNarration(
    capabilities,
    cues,
    timings.map(({ samples, words, sentences, spoken }) => ({
      samples,
      ...(words == null ? {} : { words: Uint32Array.from(words) }),
      ...(words == null || sentences == null ? {} : { sentences: Uint32Array.from(sentences) }),
      ...(words == null || spoken == null ? {} : { spoken }),
    })),
    sampleRate,
  );
}

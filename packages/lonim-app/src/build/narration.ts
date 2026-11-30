// The narration of one chapter in the app's build, with the pipeline of `lonim narrate`
// (@beff/lonim-narration's `narrateCues`): the chapter's cues of the engine's narration script;
// the cues' frames count from the chapter's start. The audio and cues of a chapter are cached,
// keyed by the chapter's spoken text, so a chapter whose words did not change is not narrated
// again.

import type { Capability } from "@beff/diy";
import {
  type ChapterSpan,
  chapterRanges,
  type Cue,
  narrateCues,
  type NarrationScript,
  type ScriptCue,
} from "@beff/lonim-narration";

import type { NarratorLike } from "../capabilities.ts";

/** The engine's estimate of a narration (`estimateNarration`): where each chapter starts and
 * ends before it is narrated. */
export interface Estimate {
  sample_rate: number;
  chapters: { first_cue: number; start_frame: number; end_frame: number }[];
}

/** The engine's narration of one chapter narrated alone (the render pass reads it). */
export interface ChapterMeta {
  sample_rate: number;
  cues: Cue[];
  chapters: ChapterSpan[];
}

/** A narrated chapter: its samples (at `meta.sample_rate`) and its cues. */
export interface NarratedChapter {
  samples: Float32Array;
  meta: ChapterMeta;
}

/** Narrated chapters by key. */
export interface ChapterStore {
  get(key: string): Promise<NarratedChapter | null>;
  put(key: string, chapter: NarratedChapter): Promise<void>;
}
export type ChapterStoreCapability = Capability<"store", ChapterStore>;

/** The cues of chapter `index` of `script`, and whether its last cue ends the script. */
export function chapterCues(script: NarrationScript, index: number): { cues: ScriptCue[]; final: boolean } {
  const range = chapterRanges(script.cues)[index];
  if (range === undefined) throw new Error(`the script has no chapter ${String(index)}`);
  return { cues: script.cues.slice(range[0], range[1]), final: range[1] === script.cues.length };
}

/** The cache key of a chapter: everything that changes its audio. */
export function chapterKey(cues: readonly ScriptCue[], final: boolean): string {
  return JSON.stringify({ voice: "bf_emma", final, cues: cues.map((c) => [c.text, c.kind]) });
}

/** Narrates chapter `index` of `script`, or takes it from `store`. */
export async function narrateChapter(
  narrator: Pick<NarratorLike, "speak">,
  store: ChapterStore,
  script: NarrationScript,
  index: number,
): Promise<NarratedChapter> {
  const { cues, final } = chapterCues(script, index);
  const key = chapterKey(cues, final);
  const kept = await store.get(key);
  if (kept) return kept;
  const {
    samples,
    sampleRate,
    cues: out,
  } = await narrateCues((text, speed) => narrator.speak(text, speed), cues, final);
  const narrated: NarratedChapter = {
    samples,
    meta: {
      sample_rate: sampleRate,
      cues: out,
      chapters: [{ first_cue: 0, start_frame: 0, end_frame: samples.length }],
    },
  };
  await store.put(key, narrated);
  return narrated;
}

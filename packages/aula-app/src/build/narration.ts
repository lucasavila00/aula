// The narration in the app's build, one cue at a time, with the pipeline of the CLI
// (@beff/aula-narration's `joinCues`): the cues of a chapter of the engine's narration script.
// The speech of each cue is kept, keyed by its text, its speed, the voice and the model
// revision, so a cue whose words did not change is not narrated again. The lead-in and the
// pause of a cue are not in the key: `joinCues` adds them.

import type { Capability } from "@beff/diy";
import {
  type ChapterSpan,
  chapterRanges,
  type Cue,
  joinCues,
  type NarrationScript,
  REVISION,
  type ScriptCue,
  type Speech,
  speedOf,
  VOICE,
} from "@beff/aula-narration";

import type { NarratorLike } from "../capabilities.ts";

/** The engine's estimate of a narration (`estimateNarration`): where each cue and chapter
 * starts and each chapter ends before it is narrated. */
export interface Estimate {
  sample_rate: number;
  /** Where the speech of each cue starts. */
  cues: { start_frame: number }[];
  chapters: { first_cue: number; start_frame: number; end_frame: number }[];
}

/** The engine's narration of the first cues of one chapter, narrated alone (the render pass
 * reads it). */
export interface ChapterMeta {
  sample_rate: number;
  cues: Cue[];
  chapters: ChapterSpan[];
}

/** The narrated cues of a chapter: their samples (at `meta.sample_rate`) and their cues. */
export interface NarratedChapter {
  samples: Float32Array;
  meta: ChapterMeta;
}

/** The speech of each narrated cue, by key. */
export interface SpeechStore {
  get(key: string): Promise<Speech | null>;
  put(key: string, speech: Speech): Promise<void>;
}
export type SpeechStoreCapability = Capability<"store", SpeechStore>;

/** The cues of chapter `index` of `script`. */
export function chapterCues(script: NarrationScript, index: number): ScriptCue[] {
  const range = chapterRanges(script.cues)[index];
  if (range === undefined) throw new Error(`the script has no chapter ${String(index)}`);
  return script.cues.slice(range[0], range[1]);
}

/** The store key of a cue: everything that changes its speech. */
export function cueKey(cue: ScriptCue): string {
  return JSON.stringify({ text: cue.text, speed: speedOf(cue), voice: VOICE, revision: REVISION });
}

/** The speech of the leading cues of `cues` that `store` has, up to the first one it has not. */
export async function storedSpeeches(store: SpeechStore, cues: readonly ScriptCue[]): Promise<Speech[]> {
  const out: Speech[] = [];
  for (const cue of cues) {
    const speech = await store.get(cueKey(cue));
    if (!speech) break;
    out.push(speech);
  }
  return out;
}

/** The speech of `cue`: from `store`, or narrated with `narrator` and kept in `store`. */
export async function narrateCue(
  narrator: Pick<NarratorLike, "speak">,
  store: SpeechStore,
  cue: ScriptCue,
): Promise<Speech> {
  const key = cueKey(cue);
  const kept = await store.get(key);
  if (kept) return kept;
  const speech = await narrator.speak(cue.text, speedOf(cue));
  await store.put(key, speech);
  return speech;
}

/** The first `speeches.length` cues of a chapter's `cues`, joined: one span from sample 0. */
export function joinChapter(cues: readonly ScriptCue[], speeches: readonly Speech[]): NarratedChapter {
  const { samples, sampleRate, cues: out } = joinCues(cues.slice(0, speeches.length), speeches);
  return {
    samples,
    meta: {
      sample_rate: sampleRate,
      cues: out,
      chapters: [{ first_cue: 0, start_frame: 0, end_frame: samples.length }],
    },
  };
}

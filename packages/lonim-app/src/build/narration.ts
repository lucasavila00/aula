// The narration of one chapter in the app's build, the way narrate.py narrates for the CLI:
// each cue of the chapter, from the engine's narration script (`narrationScript`: the title,
// then each chapter's heading and paragraphs, the script that the CLI gives narrate.py), is
// spoken alone by the narrator, with a lead-in before headings and a pause after each cue; the
// cues' frames count from the chapter's start. The audio and cues of a chapter are cached,
// keyed by the chapter's spoken text, so a chapter whose words did not change is not narrated
// again.

import type { Capability } from "@beff/diy";

import type { NarratorLike } from "../capabilities.ts";

/** One cue of the engine's narration script. */
export interface ScriptCue {
  text: string;
  kind: "title" | "heading" | "paragraph";
}

/** The engine's narration script (`narrationScript`). */
export interface NarrationScript {
  cues: ScriptCue[];
}

/** The engine's estimate of a narration (`estimateNarration`): where each chapter starts and
 * ends before it is narrated. */
export interface Estimate {
  sample_rate: number;
  chapters: { first_cue: number; start_frame: number; end_frame: number }[];
}

/** One word of a narrated cue, in audio samples from the chapter's start. */
export interface CueWord {
  text: string;
  char: number;
  start_frame: number;
  end_frame: number;
}

/** One narrated cue, in audio samples from the chapter's start. */
export interface Cue extends ScriptCue {
  start_frame: number;
  speech_start_frame: number;
  end_frame: number;
  words: CueWord[];
}

/** The engine's narration of one chapter narrated alone (the render pass reads it). */
export interface ChapterMeta {
  sample_rate: number;
  cues: Cue[];
  chapters: { first_cue: number; start_frame: number; end_frame: number }[];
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

/** Each chapter's `[first, stop)` cue indexes: the title, then one chapter per heading (as
 * narrate.py splits the script). */
export function chapterRanges(script: NarrationScript): [number, number][] {
  const starts = script.cues.flatMap((cue, i) => (i === 0 || cue.kind !== "paragraph" ? [i] : []));
  return starts.map((start, i) => [start, starts[i + 1] ?? script.cues.length]);
}

/** The cues of chapter `index` of `script`, and whether its last cue ends the script. */
export function chapterCues(script: NarrationScript, index: number): { cues: ScriptCue[]; final: boolean } {
  const range = chapterRanges(script)[index];
  if (range === undefined) throw new Error(`the script has no chapter ${String(index)}`);
  return { cues: script.cues.slice(range[0], range[1]), final: range[1] === script.cues.length };
}

/** The cache key of a chapter: everything that changes its audio. */
export function chapterKey(cues: readonly ScriptCue[], final: boolean): string {
  return JSON.stringify({ voice: "bf_emma", final, cues: cues.map((c) => [c.text, c.kind]) });
}

/** Seconds of silence before a cue. */
const leadIn = (cue: ScriptCue): number => (cue.kind === "title" ? 0.8 : cue.kind === "heading" ? 1.4 : 0);
/** Seconds of silence after a cue; none after the script's last one. */
const pause = (cue: ScriptCue, last: boolean): number =>
  last ? 0 : cue.kind === "title" ? 1.7 : cue.kind === "heading" ? 1.1 : 0.25;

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
  const parts: Float32Array[] = [];
  const out: Cue[] = [];
  let at = 0;
  let rate = 0;
  for (const [i, cue] of cues.entries()) {
    const speech = await narrator.speak(cue.text, cue.kind === "paragraph" ? 1.0 : 0.9);
    if (!speech.samples.length || speech.samples.some((s) => !Number.isFinite(s))) {
      throw new Error(`the narrator returned empty or invalid audio for ${JSON.stringify(cue.text.slice(0, 60))}`);
    }
    if (rate !== 0 && speech.sampleRate !== rate) throw new Error("the narrator changed its sample rate");
    rate = speech.sampleRate;
    const lead = Math.round(leadIn(cue) * rate);
    const speechStart = at + lead;
    const end = speechStart + speech.samples.length;
    const after = Math.floor(pause(cue, final && i === cues.length - 1) * rate);
    out.push({
      text: cue.text,
      kind: cue.kind,
      start_frame: at,
      speech_start_frame: speechStart,
      end_frame: end,
      words: speech.words.map((w) => ({
        text: w.text,
        char: w.char,
        start_frame: speechStart + Math.round(w.start * rate),
        end_frame: speechStart + Math.round(w.end * rate),
      })),
    });
    parts.push(new Float32Array(lead), speech.samples, new Float32Array(after));
    at = end + after;
  }
  const samples = new Float32Array(at);
  let offset = 0;
  for (const part of parts) {
    samples.set(part, offset);
    offset += part.length;
  }
  const narrated: NarratedChapter = {
    samples,
    meta: { sample_rate: rate, cues: out, chapters: [{ first_cue: 0, start_frame: 0, end_frame: at }] },
  };
  await store.put(key, narrated);
  return narrated;
}

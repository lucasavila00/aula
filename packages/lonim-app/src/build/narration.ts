// The narration of one chapter in the app's build, the way narrate.py narrates for the CLI:
// each cue of the chapter (its heading, paragraphs, list items and table rows, as the engine's
// estimate splits the script) is spoken alone by the narrator, with a lead-in
// before headings and a pause after each cue; the cues' frames count from the chapter's start.
// The audio and cues of a chapter are cached, keyed by the chapter's spoken text, so a chapter
// whose words did not change is not narrated again.

import type { Capability } from "@beff/diy";

import type { NarratorLike } from "../capabilities.ts";

/** One cue of the engine's estimate (`estimateNarration`): what to speak, and how. */
export interface EstimatedCue {
  text: string;
  heading: boolean;
  /** 1 for the title, 2 for a chapter heading, 0 for body text. */
  heading_level: number;
  kind: string;
}

/** The engine's estimate of a narration: its cues and where each chapter starts. */
export interface Estimate {
  sample_rate: number;
  cues: EstimatedCue[];
  chapters: { title: string; first_cue: number; start_frame: number; end_frame: number }[];
}

/** One word of a narrated cue, in audio samples from the chapter's start. */
export interface CueWord {
  text: string;
  char: number;
  start_frame: number;
  end_frame: number;
}

/** One narrated cue, in audio samples from the chapter's start. */
export interface Cue extends EstimatedCue {
  start_frame: number;
  speech_start_frame: number;
  end_frame: number;
  words: CueWord[];
}

/** The engine's narration of one chapter narrated alone (the render pass reads it). */
export interface ChapterMeta {
  sample_rate: number;
  cues: Cue[];
  chapters: { title: string; first_cue: number; start_frame: number; end_frame: number }[];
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

/** The cues of chapter `index` of `estimate`, and whether its last cue ends the script. */
export function chapterCues(estimate: Estimate, index: number): { cues: EstimatedCue[]; final: boolean } {
  const chapter = estimate.chapters[index];
  if (chapter === undefined) throw new Error(`the script has no chapter ${String(index)}`);
  const stop = estimate.chapters[index + 1]?.first_cue ?? estimate.cues.length;
  return { cues: estimate.cues.slice(chapter.first_cue, stop), final: stop === estimate.cues.length };
}

/** The cache key of a chapter: everything that changes its audio. */
export function chapterKey(cues: readonly EstimatedCue[], final: boolean): string {
  return JSON.stringify({ voice: "bf_emma", final, cues: cues.map((c) => [c.text, c.heading, c.heading_level]) });
}

/** Seconds of silence before a cue. */
const leadIn = (cue: EstimatedCue): number => (cue.heading_level === 1 ? 0.8 : cue.heading ? 1.4 : 0);
/** Seconds of silence after a cue; none after the script's last one. */
const pause = (cue: EstimatedCue, last: boolean): number =>
  last ? 0 : cue.heading_level === 1 ? 1.7 : cue.heading ? 1.1 : 0.25;

/** Narrates chapter `index` of `estimate`, or takes it from `store`. */
export async function narrateChapter(
  narrator: Pick<NarratorLike, "speak">,
  store: ChapterStore,
  estimate: Estimate,
  index: number,
): Promise<NarratedChapter> {
  const { cues, final } = chapterCues(estimate, index);
  const key = chapterKey(cues, final);
  const kept = await store.get(key);
  if (kept) return kept;
  const parts: Float32Array[] = [];
  const out: Cue[] = [];
  let at = 0;
  let rate = 0;
  for (const [i, cue] of cues.entries()) {
    const speech = await narrator.speak(cue.text, cue.heading ? 0.9 : 1.0);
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
      ...cue,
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
  const title = (cues[0]?.text ?? "").replace(/[.!?]+$/, "");
  const narrated: NarratedChapter = {
    samples,
    meta: { sample_rate: rate, cues: out, chapters: [{ title, first_cue: 0, start_frame: 0, end_frame: at }] },
  };
  await store.put(key, narrated);
  return narrated;
}

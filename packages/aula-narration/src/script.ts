// The narration of a script (the engine's `narrationScript`: the title, then each chapter's
// heading and paragraphs): each cue is spoken alone, with the silences that the script gives
// each cue: a lead-in before and a pause after. The CLI narrates the whole script; the web app narrates
// one cue at a time and joins the cues of a chapter narrated so far (`joinCues`).

import type { ScriptCue } from "@beff/aula/text";

import type { Speech } from "./kokoro.ts";

export type { ScriptCue };

/** The engine's narration script (`narrationScript`). */
export interface NarrationScript {
  cues: ScriptCue[];
}

/** One word of a narrated cue, in audio samples. */
export interface CueWord {
  text: string;
  char: number;
  start_frame: number;
  end_frame: number;
}

/** One narrated cue, in audio samples: where its lead-in starts, where its speech starts and
 * ends, and its words. */
export interface Cue extends Pick<ScriptCue, "text" | "kind"> {
  start_frame: number;
  speech_start_frame: number;
  end_frame: number;
  words: CueWord[];
}

/** A chapter of a narration: its first cue and its audio samples `[start_frame, end_frame)`. */
export interface ChapterSpan {
  first_cue: number;
  start_frame: number;
  end_frame: number;
}

/** Each chapter's `[first, stop)` cue indexes: the title, then one chapter per heading. */
export function chapterRanges(cues: readonly Pick<ScriptCue, "kind">[]): [number, number][] {
  const starts = cues.flatMap((cue, i) => (i === 0 || cue.kind !== "paragraph" ? [i] : []));
  return starts.map((start, i) => [start, starts[i + 1] ?? cues.length]);
}

/** The speed of a cue: headings and the title are slower. */
export const speedOf = (cue: ScriptCue): number => (cue.kind === "paragraph" ? 1.0 : 0.9);

/** Narrated cues: their samples at `sampleRate`, and the cues in samples from the start. */
export interface NarratedCues {
  samples: Float32Array;
  sampleRate: number;
  cues: Cue[];
}

/** Speaks `cues` one after the other with `speak`, then joins them (`joinCues`).
 * `onCue(index)` is called before each cue is spoken. */
export async function narrateCues(
  speak: (text: string, speed: number) => Promise<Speech>,
  cues: readonly ScriptCue[],
  onCue: (index: number) => void = () => undefined,
): Promise<NarratedCues> {
  const speeches: Speech[] = [];
  for (const [i, cue] of cues.entries()) {
    if (!cue.text.trim()) throw new Error(`cue ${String(i)} (${cue.kind}) has no text`);
    onCue(i);
    speeches.push(await speak(cue.text, speedOf(cue)));
  }
  return joinCues(cues, speeches);
}

/** Joins the speech of each cue of `cues` (`speeches[i]` speaks `cues[i]`), each with its
 * lead-in and pause. The first `k` cues join to the start of the join of all cues: the same
 * samples and the same cues. */
export function joinCues(cues: readonly ScriptCue[], speeches: readonly Speech[]): NarratedCues {
  if (speeches.length !== cues.length) {
    throw new Error(`${String(speeches.length)} speeches for ${String(cues.length)} cues`);
  }
  const parts: Float32Array[] = [];
  const out: Cue[] = [];
  let at = 0;
  let rate = 0;
  for (const [i, cue] of cues.entries()) {
    const speech = speeches[i];
    if (!speech?.samples.length || speech.samples.some((s) => !Number.isFinite(s))) {
      throw new Error(`the narrator returned empty or invalid audio for ${JSON.stringify(cue.text.slice(0, 60))}`);
    }
    if (rate !== 0 && speech.sampleRate !== rate) throw new Error("the narrator changed its sample rate");
    rate = speech.sampleRate;
    const lead = Math.round(cue.leadIn * rate);
    const speechStart = at + lead;
    const end = speechStart + speech.samples.length;
    const after = Math.floor(cue.pause * rate);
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
  return { samples, sampleRate: rate, cues: out };
}

/** The chapters of narrated cues: one per `chapterRanges` range, each up to the next. */
export function chaptersOf(narrated: NarratedCues): ChapterSpan[] {
  return chapterRanges(narrated.cues).map(([first, stop]) => ({
    first_cue: first,
    start_frame: narrated.cues[first]?.start_frame ?? 0,
    end_frame: narrated.cues[stop]?.start_frame ?? narrated.samples.length,
  }));
}

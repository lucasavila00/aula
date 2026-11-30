// The narration of one section in the browser, the way `narrate.py --serve` makes it for
// `lonim web`: each cue of the section (its heading, paragraphs, list items, table rows and
// equations, as the engine's estimate splits the script) is spoken alone, with a lead-in
// before headings and a pause after each cue; the cues' frames count from the section's start.
// The audio and cues of a section are cached, keyed by the section's spoken text, so a section
// whose words did not change is not narrated again.

import type { WordTime } from "./align.ts";
import { SAMPLE_RATE } from "./kokoro.ts";

/** One cue of the engine's estimate (`estimateNarration`): what to speak, and how. */
export interface EstimatedCue {
  text: string;
  heading: boolean;
  /** 1 for the title, 2 for a section heading, 0 for body text. */
  heading_level: number;
  kind: string;
}

/** The engine's estimate of a narration: its cues and where each section starts. */
export interface Estimate {
  sample_rate: number;
  cues: EstimatedCue[];
  sections: { title: string; first_cue: number; start_frame: number; end_frame: number }[];
}

/** One word of a narrated cue, in audio samples from the section's start. */
export interface CueWord {
  text: string;
  char: number;
  start_frame: number;
  end_frame: number;
}

/** One narrated cue, in audio samples from the section's start. */
export interface Cue extends EstimatedCue {
  start_frame: number;
  speech_start_frame: number;
  end_frame: number;
  words: CueWord[];
}

/** The engine's narration of one section narrated alone (the render pass reads it). */
export interface SectionMeta {
  sample_rate: number;
  cues: Cue[];
  sections: { title: string; first_cue: number; start_frame: number; end_frame: number }[];
}

/** A narrated section: its samples at 24 kHz and its cues. */
export interface NarratedSection {
  samples: Float32Array;
  meta: SectionMeta;
}

/** Text to speech: the samples of `text` at `speed` and each word's time. */
export interface Speaker {
  speak(text: string, speed: number): Promise<{ samples: Float32Array; words: WordTime[] }>;
}

/** Narrated sections by key. */
export interface SectionStore {
  get(key: string): Promise<NarratedSection | null>;
  put(key: string, section: NarratedSection): Promise<void>;
}

/** The cues of section `index` of `estimate`, and whether its last cue ends the script. */
export function sectionCues(estimate: Estimate, index: number): { cues: EstimatedCue[]; final: boolean } {
  const section = estimate.sections[index];
  if (section === undefined) throw new Error(`the script has no section ${String(index)}`);
  const stop = estimate.sections[index + 1]?.first_cue ?? estimate.cues.length;
  return { cues: estimate.cues.slice(section.first_cue, stop), final: stop === estimate.cues.length };
}

/** The cache key of a section: everything that changes its audio. */
export function sectionKey(cues: readonly EstimatedCue[], final: boolean): string {
  return JSON.stringify({ voice: "bf_emma", final, cues: cues.map((c) => [c.text, c.heading, c.heading_level]) });
}

/** Seconds of silence before a cue. */
const leadIn = (cue: EstimatedCue): number => (cue.heading_level === 1 ? 0.8 : cue.heading ? 1.4 : 0);
/** Seconds of silence after a cue; none after the script's last one. */
const pause = (cue: EstimatedCue, last: boolean): number =>
  last ? 0 : cue.heading_level === 1 ? 1.7 : cue.heading ? 1.1 : 0.25;

/** Narrates section `index` of `estimate`, or takes it from `store`. */
export async function narrateSection(
  speaker: Speaker,
  store: SectionStore,
  estimate: Estimate,
  index: number,
): Promise<NarratedSection> {
  const { cues, final } = sectionCues(estimate, index);
  const key = sectionKey(cues, final);
  const kept = await store.get(key);
  if (kept) return kept;
  const parts: Float32Array[] = [];
  const out: Cue[] = [];
  let at = 0;
  for (const [i, cue] of cues.entries()) {
    const speech = await speaker.speak(cue.text, cue.heading ? 0.9 : 1.0);
    if (!speech.samples.length || speech.samples.some((s) => !Number.isFinite(s))) {
      throw new Error(`Kokoro returned empty or invalid audio for ${JSON.stringify(cue.text.slice(0, 60))}`);
    }
    const lead = Math.round(leadIn(cue) * SAMPLE_RATE);
    const speechStart = at + lead;
    const end = speechStart + speech.samples.length;
    const after = Math.floor(pause(cue, final && i === cues.length - 1) * SAMPLE_RATE);
    out.push({
      ...cue,
      start_frame: at,
      speech_start_frame: speechStart,
      end_frame: end,
      words: speech.words.map((w) => ({
        text: w.text,
        char: w.char,
        start_frame: speechStart + Math.round(w.start * SAMPLE_RATE),
        end_frame: speechStart + Math.round(w.end * SAMPLE_RATE),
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
  const narrated: NarratedSection = {
    samples,
    meta: { sample_rate: SAMPLE_RATE, cues: out, sections: [{ title, first_cue: 0, start_frame: 0, end_frame: at }] },
  };
  await store.put(key, narrated);
  return narrated;
}

/** The meta of section `index` alone for the render pass, with placeholders for the other
 * sections so that the scene knows its "n / total" (stream.ts's `sectionMeta`). */
export function renderMeta(meta: SectionMeta, index: number, total: number): string {
  const section = meta.sections[0];
  if (section === undefined) throw new Error("narration meta has no section");
  const sections = Array.from({ length: total }, (_, i) =>
    i < index ? { first_cue: 0 } : i === index ? section : { first_cue: meta.cues.length },
  );
  return JSON.stringify({ ...meta, sections });
}

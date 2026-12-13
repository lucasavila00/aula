// The narration of a chapter: the cues of one chapter of the engine's `narrationScript` (the
// title card, or a chapter's heading and paragraphs). Each cue is spoken alone. The engine's
// `chapterNarration` places each speech after the pause of the cue before it; this module only
// copies the samples to the places that it gives.
//
// `aula export` joins the speeches of a chapter (`joinChapter`) and puts the waits of its drawing
// into the samples (`withWaits`). The web app draws a chapter on the clock of its cues
// (`timeChapter`) and plays each cue alone: `placeCues` gives the place of each cue sound on the
// clock of the picture, and `cueSamples` its samples. Both give the same samples.

import { pick } from "@beff/aula-core/pick";
import { chapterNarration, type Narration, type NarrationWait, type ScriptCue } from "@beff/aula-core/text";

import type { WordTime } from "./align.ts";
import type { Timing } from "./aula-voice.ts";
import type { TextCue } from "./narrator.ts";
import type { Speech } from "./tokens.ts";

export type { ScriptCue };

/** The narration of a chapter and its audio samples. */
export interface NarratedChapter {
  samples: Float32Array<ArrayBuffer>;
  narration: Narration;
}

/** The start of each word, in seconds: the engine puts start i on word i of the cue. */
const starts = (words: readonly WordTime[]): Float64Array => Float64Array.from(words, (w) => w.start);

/** The narration of a chapter's `cues` (`speeches[i]` speaks the words of `cues[i]`), from
 * sample 0. */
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
    starts: starts(s.words),
    ...(s.sentences == null ? {} : { sentences: Float64Array.from(s.sentences) }),
    ...(s.spoken == null ? {} : { words: s.spoken }),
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

/** The place of one cue's sound in its chapter, on the clock of the picture (after the waits of
 * the drawing). */
export interface CuePlace {
  /** The sample of the chapter where its sound starts. */
  at: number;
  /** The samples of its sound: its speech, with the waits inside it. */
  length: number;
  /** The waits inside its speech, with `sample` from the start of the speech. */
  waits: NarrationWait[];
}

/** The place of each cue of `narration` in the chapter with the waits `waits` of its drawing
 * (`ChapterRun.waits`). A wait at the first sample of a speech is before the cue, and a wait at
 * its end is after it. Each cue sound (`cueSamples`) at its `at`, in silence of the length of the
 * chapter, gives the samples of `withWaits(joinChapter(…).samples, waits)`. */
export function placeCues(narration: Narration, waits: readonly NarrationWait[]): CuePlace[] {
  const sorted = waits.toSorted((a, b) => a.sample - b.sample);
  return narration.cues.map((cue) => {
    const start = cue.speechStartFrame;
    const end = cue.endFrame;
    const before = sorted.filter((w) => w.sample <= start).reduce((sum, w) => sum + w.samples, 0);
    const inside = sorted
      .filter((w) => w.sample > start && w.sample < end)
      .map((w) => ({ sample: w.sample - start, samples: w.samples }));
    const length = end - start + inside.reduce((sum, w) => sum + w.samples, 0);
    return { at: start + before, length, waits: inside };
  });
}

/** The sound of a cue at `place` (`placeCues`): a copy of the samples of its speech, with silence
 * for each wait inside it. */
export function cueSamples(speech: Speech, place: CuePlace): Float32Array<ArrayBuffer> {
  const length = speech.samples.length + place.waits.reduce((sum, w) => sum + w.samples, 0);
  if (length !== place.length) {
    throw new Error(`a speech of ${String(length)} samples with its waits, at a place of ${String(place.length)}`);
  }
  return withWaits(new Float32Array(speech.samples), place.waits);
}

/** The narration of a chapter's `cues` on the clock of `timings` (`timings[i]` times
 * `cues[i]`), with no audio. A timing with no words (an estimate) gives no word times. */
export function timeChapter(cues: readonly ScriptCue[], timings: readonly Timing[]): Narration {
  const rate = timings[0]?.sampleRate ?? 0;
  if (timings.some((t) => t.sampleRate !== rate)) throw new Error("the narrator changed its sample rate");
  const spoken = timings.map((t) =>
    t.words
      ? {
          samples: t.samples,
          starts: starts(t.words),
          ...(t.sentences == null ? {} : { sentences: Float64Array.from(t.sentences) }),
          ...(t.spoken == null ? {} : { words: t.spoken }),
        }
      : pick(t, ["samples"]),
  );
  return chapterNarration(cues, spoken, rate);
}

/** Starts `make` for each item of `items` at once, and gives the results in the order of
 * `items`, whatever order they end in. The narrator decides how many cues it makes at the same
 * time: the CLI's narrator gives them to the worker pool (`pooledAulaVoice`). `reading` gets the
 * index of each item before its result is read. The first failure is the error: on the pool, a cue
 * that fails stops the other cues with its error. No rejection is left unhandled. */
export async function inScriptOrder<T, R>(
  items: readonly T[],
  make: (item: T) => Promise<R>,
  reading: (index: number) => void = () => undefined,
): Promise<R[]> {
  const started = items.map(make);
  // `all` handles each rejection now: a later item may fail while an earlier one is read.
  const all = Promise.all(started);
  for (const [index, promise] of started.entries()) {
    reading(index);
    await Promise.race([promise, all]);
  }
  return all;
}

/** Narrates the script `chapters` (the cues of each chapter) with `speak`: each cue is spoken
 * alone, and `joinChapter` places it. All the cues go to `speak` at once (`inScriptOrder`), so a
 * narrator with threads makes them in parallel. `speaking` gets the number of each cue (from 1),
 * the number of cues and the cue, in the order of the script, before its speech is read. It gives
 * the audio and the narration of each chapter: `scriptAudio` joins them after the drawing gives
 * their waits. */
export async function narrateScript(
  speak: (words: readonly string[], text: TextCue) => Promise<Speech>,
  chapters: readonly (readonly ScriptCue[])[],
  speaking: (number: number, count: number, cue: ScriptCue) => void,
): Promise<NarratedChapter[]> {
  const cues = chapters.flat();
  const speeches = await inScriptOrder(
    cues,
    (cue) => speak(cue.words, cue),
    (index) => {
      const cue = cues[index];
      if (cue != null) speaking(index + 1, cues.length, cue);
    },
  );
  let at = 0;
  const narrated = chapters.map((chapter) => {
    const own = speeches.slice(at, at + chapter.length);
    at += chapter.length;
    return joinChapter(chapter, own);
  });
  if (!narrated.some((c) => c.narration.sampleRate > 0)) throw new Error("the script has no cues");
  return narrated;
}

/** The audio of a video: the samples of each chapter of `chapters` with the waits of its drawing
 * (`waits[i]` of chapter `i`, `ChapterRun.waits`), one after the other, at `sampleRate`: the
 * audio of `aula export`. */
export function scriptAudio(
  chapters: readonly NarratedChapter[],
  waits: readonly (readonly NarrationWait[])[],
): { samples: Float32Array<ArrayBuffer>; sampleRate: number } {
  const sounds = chapters.map((c, i) => withWaits(c.samples, waits[i] ?? []));
  const samples = new Float32Array(sounds.reduce((sum, s) => sum + s.length, 0));
  let at = 0;
  for (const sound of sounds) {
    samples.set(sound, at);
    at += sound.length;
  }
  const sampleRate = chapters.find((c) => c.narration.sampleRate > 0)?.narration.sampleRate ?? 0;
  return { samples, sampleRate };
}

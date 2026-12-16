// The narration of a chapter: the cues of one chapter of the engine's `narrationScript` (the
// title card, or a chapter's heading and paragraphs). Each cue is spoken alone. The engine's
// `chapterNarration` places each speech after the pause of the cue before it, and the mixer puts
// the samples of each speech at its place on the timeline of the drawn chapter
// (`DrawnTimeline.cues`). No code here copies a sample.

import { chapterNarration, type EngineClient, type Narration, type ScriptCue, type SpokenCue } from "aula-engine";

import type { Timing } from "./aula-voice.ts";
import type { Speech, TextCue } from "./narrator.ts";

/** The narration of a chapter and the speech of each of its cues. */
export interface NarratedChapter {
  speeches: Speech[];
  narration: Narration;
}

/** `xs` as the engine reads a list of samples. */
const list = (xs: readonly number[] | null | undefined): Uint32Array | null | undefined =>
  xs == null ? undefined : Uint32Array.from(xs);

/** The clock of a speech or a timing as the engine reads it (`SpokenCue`). */
export function spokenCue(clock: {
  samples: number;
  words: readonly number[] | null | undefined;
  sentences: readonly number[] | null | undefined;
  sounds?: readonly number[] | null | undefined;
  spoken?: number | null | undefined;
}): SpokenCue {
  const words = list(clock.words);
  const sentences = list(clock.sentences);
  const sounds = list(clock.sounds);
  return {
    samples: clock.samples,
    ...(words == null ? {} : { words }),
    ...(sentences == null ? {} : { sentences }),
    ...(sounds == null ? {} : { sounds }),
    ...(clock.spoken == null ? {} : { spoken: clock.spoken }),
  };
}

/** The narration of a chapter's `cues` (`speeches[i]` speaks the words of `cues[i]`), from
 * sample 0. */
export function narratedChapter(
  engine: EngineClient,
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
  const spoken = speeches.map((s) => spokenCue({ ...s, samples: s.samples.length }));
  return { speeches: [...speeches], narration: chapterNarration(engine, cues, spoken, rate) };
}

/** The narration of a chapter's `cues` on the clock of `timings` (`timings[i]` times
 * `cues[i]`), with no audio. A timing with no words (an estimate) gives no word times. */
export function timeChapter(engine: EngineClient, cues: readonly ScriptCue[], timings: readonly Timing[]): Narration {
  const rate = timings[0]?.sampleRate ?? 0;
  if (timings.some((t) => t.sampleRate !== rate)) throw new Error("the narrator changed its sample rate");
  return chapterNarration(
    engine,
    cues,
    timings.map((t) => (t.words ? spokenCue(t) : { samples: t.samples })),
    rate,
  );
}

/** Starts `make` for each item of `items` at once, and gives the results in the order of
 * `items`, whatever order they end in. The narrator decides how many cues it makes at the same
 * time: the CLI's narrator gives them to the worker pool (`pooledAulaVoice`). `reading` gets the
 * index of each item before its result is read. The first failure is the error: on the pool, a cue
 * that fails stops the other cues with its error. No rejection is left unhandled. */
export async function inScriptOrder<T, R>(
  items: readonly T[],
  make: (item: T) => Promise<R>,
  reading: (index: number) => void,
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
 * alone, and the engine places it (`chapterNarration`). All the cues go to `speak` at once (`inScriptOrder`), so a
 * narrator with threads makes them in parallel. `speaking` gets the number of each cue (from 1),
 * the number of cues and the cue, in the order of the script, before its speech is read. It gives
 * the speech of each cue and the narration of each chapter: the mixer places each speech on the
 * timeline of its drawn chapter. */
export async function narrateScript(
  engine: EngineClient,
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
    return narratedChapter(engine, chapter, own);
  });
  if (!narrated.some((c) => c.narration.sampleRate > 0)) throw new Error("the script has no cues");
  return narrated;
}

// The one narrator path of every voice (#1009): a voice gives only the speech of a cue (each
// voice paces it with the engine's `paceSpeech`), its check for `aula check` (`tryTime`) and its
// predicted clock (`predict`, #1362: the duration predictor alone, with no speech). The clock of a
// cue (`time`) is read from its speech, so a cue costs the same for its clock and for its speech:
// the narrator keeps its last speeches, and the speech after the clock of a cue is not made again.
// `tryTime` is read from the same kept speech (#1365), so a Phonon cue's reference layout runs
// once in a worker. `speak` gives a copy of the kept samples, so a caller can transfer it to
// another thread.
//
// With a clock (`now`, the page's workers), a speech has the seconds of its `make` (`Speech.work`,
// #1394): the player reads them to tell a voice that is slower than playback. The first speech of
// a narrator has none (its `make` loads the files and the model), and neither has a kept speech that
// is given again.

import type { Either } from "aula-engine";

import type { NoSpokenKind, Timing } from "./aula-voice.ts";
import type { Narrator, TextCue } from "./narrator.ts";
import type { Speech } from "./tokens.ts";

/** The speeches that a narrator keeps. */
const KEPT = 16;

/** The clock of `speech`: its length and its word times, without its samples. */
export function timingOf({ samples, sampleRate, words, spoken, sentences, sounds }: Speech): Timing {
  return {
    samples: samples.length,
    sampleRate,
    words,
    sentences,
    ...(sounds == null ? {} : { sounds }),
    ...(spoken == null ? {} : { spoken }),
  };
}

/** Throws the error `speak` / `time` give for a cue with no phonemes or no spoken sound. */
function throwNoSpoken(kind: NoSpokenKind, text: string): never {
  if (kind === "no-phonemes") throw new Error(`Nothing to say: ${JSON.stringify(text)} has no phonemes`);
  throw new Error(`Nothing to say: ${JSON.stringify(text)} has no spoken sounds`);
}

/** The narrator of the voice whose speech is `make`, with its last `KEPT` speeches kept by the
 * words and the text of their cue, the check `tryTime` (the clock of the kept speech) and the
 * predicted clock `predict` of the voice. `make` gives a `Left` for a cue with no phonemes or no
 * spoken sound: `tryTime` returns it, and `speak` / `time` throw it. With `now` (milliseconds on
 * the clock of the worker), each speech that `make` gives after the first one has the seconds of
 * its `make` (`Speech.work`), with the `work.reference` that `make` gave. */
export function speechNarrator(
  make: (words: readonly string[], text: TextCue) => Promise<Either<NoSpokenKind, Speech>>,
  predict: Narrator["predict"],
  now?: (() => number) | null | undefined,
): Narrator {
  const kept = new Map<string, Promise<Either<NoSpokenKind, Speech>>>();
  /** True after the first `make` ended: it loaded the files and the model. */
  let loaded = false;
  /** `make`, with the seconds of its work: none for a `make` that started before the first one
   * ended. */
  const timed = async (words: readonly string[], text: TextCue): Promise<Either<NoSpokenKind, Speech>> => {
    const measured = loaded && now != null;
    const start = now?.() ?? 0;
    const made = await make(words, text);
    loaded = true;
    if (made._tag === "Left") return made;
    const { work, ...speech } = made.right;
    if (!measured) return { _tag: "Right", right: speech };
    const seconds = (now() - start) / 1000;
    const reference = work?.reference;
    return { _tag: "Right", right: { ...speech, work: reference == null ? { seconds } : { seconds, reference } } };
  };
  /** The kept speech of the cue: its samples stay with the narrator. `fresh` is true when this call
   * made it. */
  const speech = (
    words: readonly string[],
    text: TextCue,
  ): { made: Promise<Either<NoSpokenKind, Speech>>; fresh: boolean } => {
    const key = JSON.stringify([words, text.plain, Array.from(text.sentences), text.sentencePause]);
    const found = kept.get(key);
    if (found) return { made: found, fresh: false };
    const made = timed(words, text);
    kept.set(key, made);
    for (const old of kept.keys()) {
      if (kept.size <= KEPT) break;
      kept.delete(old);
    }
    return { made, fresh: true };
  };
  /** The kept speech of the cue, thrown when it is a `Left`. */
  const spoken = async (words: readonly string[], text: TextCue): Promise<{ said: Speech; fresh: boolean }> => {
    const { made, fresh } = speech(words, text);
    const either = await made;
    if (either._tag === "Left") throwNoSpoken(either.left, words.join(" "));
    return { said: either.right, fresh };
  };
  return {
    // A copy of the samples: a caller can transfer them to another thread, and the kept ones must
    // stay for the next call. A kept speech given again has no `work`: this call did not make it.
    speak: async (words, text) => {
      const { said, fresh } = await spoken(words, text);
      const { work, ...rest } = said;
      return fresh && work != null
        ? { ...rest, work, samples: said.samples.slice() }
        : { ...rest, samples: said.samples.slice() };
    },
    time: async (words, text) => timingOf((await spoken(words, text)).said),
    tryTime: async (_storage, words, text) => {
      const made = await speech(words, text).made;
      return made._tag === "Left" ? made : { _tag: "Right", right: timingOf(made.right) };
    },
    predict,
  };
}

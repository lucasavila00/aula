// The one narrator path of every voice (#1009): a voice gives only the speech of a cue (each
// voice paces it with `pacedSpeech` of pace.ts), its check for `aula check` (`tryTime`) and its
// predicted clock (`predict`, #1362: the duration predictor alone, with no speech). The clock of a
// cue (`time`) is read from its speech, so a cue costs the same for its clock and for its speech:
// the narrator keeps its last speeches, and the speech after the clock of a cue is not made again.
// `tryTime` is read from the same kept speech (#1365), so a Phonon cue's reference layout runs
// once in a worker. `speak` gives a copy of the kept samples, so a caller can transfer it to
// another thread.

import type { Either } from "@beff/aula-core/errors";

import type { NoSpokenKind, Timing } from "./aula-voice.ts";
import type { Narrator, TextCue } from "./narrator.ts";
import type { Speech } from "./tokens.ts";

/** The speeches that a narrator keeps. */
const KEPT = 16;

/** The clock of `speech`: its length and its word times, without its samples. */
export function timingOf({ samples, sampleRate, words, spoken, sentences }: Speech): Timing {
  return { samples: samples.length, sampleRate, words, sentences, ...(spoken === undefined ? {} : { spoken }) };
}

/** Throws the error `speak` / `time` give for a cue with no phonemes or no spoken sound. */
function throwNoSpoken(kind: NoSpokenKind, text: string): never {
  if (kind === "no-phonemes") throw new Error(`Nothing to say: ${JSON.stringify(text)} has no phonemes`);
  throw new Error(`Nothing to say: ${JSON.stringify(text)} has no spoken sounds`);
}

/** The narrator of the voice whose speech is `make`, with its last `KEPT` speeches kept by the
 * words and the text of their cue, the check `tryTime` (the clock of the kept speech) and the
 * predicted clock `predict` of the voice. `make` gives a `Left` for a cue with no phonemes or no
 * spoken sound: `tryTime` returns it, and `speak` / `time` throw it. */
export function speechNarrator(
  make: (words: readonly string[], text: TextCue) => Promise<Either<NoSpokenKind, Speech>>,
  predict: Narrator["predict"],
): Narrator {
  const kept = new Map<string, Promise<Either<NoSpokenKind, Speech>>>();
  /** The kept speech of the cue: its samples stay with the narrator. */
  const speech = (words: readonly string[], text: TextCue): Promise<Either<NoSpokenKind, Speech>> => {
    const key = JSON.stringify([words, text.plain, Array.from(text.sentences), text.sentencePause]);
    const found = kept.get(key);
    if (found) return found;
    const made = make(words, text);
    kept.set(key, made);
    for (const old of kept.keys()) {
      if (kept.size <= KEPT) break;
      kept.delete(old);
    }
    return made;
  };
  /** The kept speech of the cue, thrown when it is a `Left`. */
  const spoken = async (words: readonly string[], text: TextCue): Promise<Speech> => {
    const made = await speech(words, text);
    if (made._tag === "Left") throwNoSpoken(made.left, words.join(" "));
    return made.right;
  };
  return {
    // A copy of the samples: a caller can transfer them to another thread, and the kept ones must
    // stay for the next call.
    speak: async (words, text) => {
      const made = await spoken(words, text);
      return { ...made, samples: made.samples.slice() };
    },
    time: async (words, text) => timingOf(await spoken(words, text)),
    tryTime: async (_storage, words, text) => {
      const made = await speech(words, text);
      return made._tag === "Left" ? made : { _tag: "Right", right: timingOf(made.right) };
    },
    predict,
  };
}

// The one narrator path of every voice (#1009): a voice gives only the speech of a cue (each
// voice paces it with `pacedSpeech` of pace.ts), its check for `aula check` (`tryTime`) and its
// predicted clock (`predict`, #1362: the duration predictor alone, with no speech). The clock of a
// cue (`time`) is read from its speech, so a cue costs the same for its clock and for its speech:
// the narrator keeps its last speeches, and the speech after the clock of a cue is not made again.
// `speak` gives a copy of the kept samples, so a caller can transfer it to another thread.

import type { Timing } from "./aula-voice.ts";
import type { Narrator, TextCue } from "./narrator.ts";
import type { Speech } from "./tokens.ts";

/** The speeches that a narrator keeps. */
const KEPT = 16;

/** The clock of `speech`: its length and its word times, without its samples. */
export function timingOf({ samples, sampleRate, words, spoken, sentences }: Speech): Timing {
  return { samples: samples.length, sampleRate, words, sentences, ...(spoken === undefined ? {} : { spoken }) };
}

/** The narrator of the voice whose speech is `make`, with its last `KEPT` speeches kept by the
 * words and the text of their cue, the check `tryTime` and the predicted clock `predict`. */
export function speechNarrator(
  make: (words: readonly string[], text: TextCue) => Promise<Speech>,
  tryTime: Narrator["tryTime"],
  predict: Narrator["predict"],
): Narrator {
  const kept = new Map<string, Promise<Speech>>();
  /** The kept speech of the cue: its samples stay with the narrator. */
  const speech = (words: readonly string[], text: TextCue): Promise<Speech> => {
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
  return {
    // A copy of the samples: a caller can transfer them to another thread, and the kept ones must
    // stay for the next call.
    speak: async (words, text) => {
      const made = await speech(words, text);
      return { ...made, samples: made.samples.slice() };
    },
    time: async (words, text) => timingOf(await speech(words, text)),
    tryTime,
    predict,
  };
}

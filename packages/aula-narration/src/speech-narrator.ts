// The one narrator path of every voice (#1009): a voice gives only the speech of a cue (each
// voice paces it with `pacedSpeech` of pace.ts) and its check for `aula check`. The clock of a cue
// (`time`) is read from its speech, so a cue costs the same for its clock and for its speech: the
// narrator keeps its last speeches, and the speech after the clock of a cue is not made again.

import type { Timing } from "./aula-voice.ts";
import type { Narrator, TextCue } from "./narrator.ts";
import type { Speech } from "./tokens.ts";

/** The speeches that a narrator keeps. */
const KEPT = 16;

/** The clock of `speech`: its length and its word times, without its samples. */
export function timingOf({ samples, sampleRate, words, spoken }: Speech): Timing {
  return { samples: samples.length, sampleRate, words, ...(spoken === undefined ? {} : { spoken }) };
}

/** The narrator of the voice whose speech is `make`, with its last `KEPT` speeches kept by the
 * words and the text of their cue, and the check `tryTime`. */
export function speechNarrator(
  make: (words: readonly string[], text: TextCue) => Promise<Speech>,
  tryTime: Narrator["tryTime"],
): Narrator {
  const kept = new Map<string, Promise<Speech>>();
  const speak = (words: readonly string[], text: TextCue): Promise<Speech> => {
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
    speak,
    time: async (words, text) => timingOf(await speak(words, text)),
    tryTime,
  };
}

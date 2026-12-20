// The one narrator path of every voice (#1009): a voice gives only the speech of a cue (the
// engine paces it), the clock of its sound as a value with `no-speech` (`tryTime`) and its
// predicted clock (`predict`, #1362: the duration predictor alone, with no speech). The clock of a
// cue (`time`) is read from its speech, so a cue costs the same for its clock and for its speech:
// the narrator keeps its last speeches, and the speech after the clock of a cue is not made again.
// `tryTime` is read from the same kept speech (#1365), so a Phonon cue's reference layout runs
// once in a worker. `speak` gives a copy of the kept samples, so a caller can transfer it to
// another thread.

import type { NarrationLanguage } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  catalogVoice,
  type Either,
  fault,
  getCatalogMemoized,
  once,
  type RunStorageCapability,
  textEngine,
} from "aula-engine";

import type { SpeechTiming, NoSpokenKind, Timing } from "./aula-voice.ts";
import type * as AulaVoiceTts from "./aula-voice-tts.ts";
import type { Narrator, Speech, TextCue } from "./narrator.ts";

/** The speeches that a narrator keeps. */
const KEPT = 16;

/** The clock of `speech`: its length and its word times, without its samples. */
export function timingOf({ samples, sampleRate, words, spoken, sentences, sounds }: Speech): Timing {
  return {
    samples: samples.length,
    sampleRate,
    ...(words == null ? {} : { words }),
    ...(sentences == null ? {} : { sentences }),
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
 * words and the text of their cue, its sound clock as a value (`tryTime`) and the predicted clock
 * `predict` of the voice. `make` gives a `Left` for a cue with no phonemes or no spoken sound:
 * `tryTime` returns its `no-speech`, and `speak` / `time` throw it. */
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
    const either = await speech(words, text);
    if (either._tag === "Left") throwNoSpoken(either.left, words.join(" "));
    return either.right;
  };
  return {
    // A copy of the samples and the word-time arrays: a caller can transfer them to another
    // thread, and the kept ones must stay for the next call.
    speak: async (words, text) => {
      const said = await spoken(words, text);
      return {
        ...said,
        samples: said.samples.slice(),
        ...(said.words == null ? {} : { words: said.words.slice() }),
        ...(said.sentences == null ? {} : { sentences: said.sentences.slice() }),
        ...(said.sounds == null ? {} : { sounds: said.sounds.slice() }),
      };
    },
    time: async (words, text) => timingOf(await spoken(words, text)),
    tryTime: async (words, text): Promise<SpeechTiming> => {
      const made = await speech(words, text);
      return made._tag === "Left" ? { tag: "no-speech", val: made.left } : { tag: "timing", val: timingOf(made.right) };
    },
    predict,
  };
}

/** The model of aula-voice and the calls that speak with it, loaded. */
interface Loaded {
  model: AulaVoiceTts.AulaVoiceModel;
  /** The samples a second of its speech (the catalog's `sampleRate`). */
  sampleRate: number;
  speakCue: typeof AulaVoiceTts.speakCue;
  timeCue: typeof AulaVoiceTts.timeCue;
}

/** The aula voice `voice` speaking `language` on aula's engine (aula-voice-tts), kept in
 * `runStorage`. The model loads on the first text from the weight file of the voice
 * (`assets.hosted` of its file in the catalog); its import loads only then. The engine speaks
 * each cue (`speakCue`) and times it with the duration predictor alone (`timeCue`). */
export function getAulaVoiceNarratorMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  voice: string,
  language: NarrationLanguage,
): Narrator {
  const loaded = (): Promise<Loaded> =>
    once(capabilities, `aula-voice:${voice}:${language}`, async (): Promise<Loaded> => {
      const { aulaVoiceModel, speakCue, timeCue } = await import("./aula-voice-tts.ts");
      await textEngine(capabilities, language);
      const catalog = await getCatalogMemoized(capabilities);
      const file = catalogVoice(catalog, voice).files[0] ?? fault(`the voice ${voice} has no weight file`, "report it");
      const weights = await capabilities.assets.hosted(file);
      if (weights._tag === "Left") throw new Error(weights.left);
      return { model: aulaVoiceModel(capabilities, weights.right), sampleRate: catalog.sampleRate, speakCue, timeCue };
    });
  return once(capabilities, `aula-voice-narrator:${voice}:${language}`, () =>
    speechNarrator(
      async (words, text) => {
        const { model, sampleRate, speakCue } = await loaded();
        return speakCue(model, sampleRate, language, words, text);
      },
      async (words, text) => {
        const { model, sampleRate, timeCue } = await loaded();
        return timeCue(model, sampleRate, language, words, text);
      },
    ),
  );
}

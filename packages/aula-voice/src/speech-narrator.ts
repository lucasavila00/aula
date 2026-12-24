// The narrator of each voice in a thread. It keeps its last speeches: aula-voice is the reference of the
// word times of the Phonon voices, and `aula narrate` makes one sentence with some voices, one after the
// other. `speak` gives a copy of the kept speech, so a caller can transfer it to another thread.

import type { NarrationLanguage } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  catalogLanguage,
  catalogVoice,
  type EngineClient,
  fault,
  getCatalogMemoized,
  once,
  type RunStorageCapability,
  type SentenceSpeech,
  textEngine,
} from "aula-engine";

import type { Narrator } from "./narrator.ts";

/** A loaded model of aula-voice. */
type AulaVoiceModel = ReturnType<EngineClient["tts"]["TtsModel"]["load"]>;

/** The speeches that a narrator keeps. */
const KEPT = 16;

/** The narrator of the voice whose speech is `make`, with its last `KEPT` speeches, and the predicted
 * time `predict`. */
export function speechNarrator(make: Narrator["speak"], predict: Narrator["predict"]): Narrator {
  const kept = new Map<string, Promise<SentenceSpeech>>();
  return {
    speak: async (sentence) => {
      const key = JSON.stringify([sentence.words, sentence.plain]);
      const speech = kept.get(key) ?? make(sentence);
      kept.set(key, speech);
      for (const old of kept.keys()) {
        if (kept.size <= KEPT) break;
        kept.delete(old);
      }
      const { samples, words } = await speech;
      return { samples: samples.slice(), words: words.slice() };
    },
    predict,
  };
}

/** The aula voice `voice` speaking `language` on aula's engine (crates/aula-voice-tts), kept in
 * `runStorage`. The model loads on the first sentence from the weight file of the voice
 * (`assets.hosted` of its file in the catalog). The engine speaks each sentence and times it with the
 * duration predictor alone. */
export function getAulaVoiceNarratorMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  voice: string,
  language: NarrationLanguage,
): Narrator {
  const loaded = (): Promise<AulaVoiceModel> =>
    once(capabilities, `aula-voice:${voice}:${language}`, async () => {
      const client = await textEngine(capabilities, language);
      const catalog = await getCatalogMemoized(capabilities);
      const file = catalogVoice(catalog, voice).files[0] ?? fault(`the voice ${voice} has no weight file`, "report it");
      const weights = await capabilities.assets.hosted(file);
      if (weights._tag === "Left") throw new Error(weights.left);
      return client.tts.TtsModel.load(weights.right);
    });
  return once(capabilities, `aula-voice-narrator:${voice}:${language}`, () =>
    speechNarrator(
      async (sentence) => {
        const spoken = (await loaded()).speakSentence(sentence, language);
        if (spoken.tag === "ok") return spoken.val;
        const what = spoken.val === "no-phonemes" ? "phonemes" : "spoken sounds";
        throw new Error(`Nothing to say: ${JSON.stringify(sentence.plain)} has no ${what}`);
      },
      async (sentence) => (await loaded()).timeSentence(sentence, language),
    ),
  );
}

/** The default aula voice of `language`: the reference of the word times of a voice that gives none, and
 * the voice of the predicted times. */
export async function getReferenceMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  language: NarrationLanguage,
): Promise<Narrator> {
  const catalog = await getCatalogMemoized(capabilities);
  return getAulaVoiceNarratorMemoized(capabilities, catalogLanguage(catalog, language).defaultVoice, language);
}

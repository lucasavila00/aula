// The live narrator, with no platform in it: aula-voice on aula's engine (crates/aula-voice-tts), one voice
// for each language. It loads on its first sentence from the weight file of `assets.hosted` (the CLI: the
// asset cache; a worker of the page: the bytes that the page downloaded), so a sentence gives the same
// samples in a command and in the browser.

import type { NarrationLanguage } from "@beff/aula";
import type { Capabilities, Capability } from "@beff/diy";
import {
  type AssetsCapability,
  type Either,
  type EngineClient,
  fault,
  type MeasuredCue,
  once,
  type RunStorageCapability,
  type Sentence,
  type SentenceSpeech,
  type SentenceTime,
  textEngine,
} from "aula-engine";

/** A narrator: the speech of one sentence, and its predicted time. A narrator gets no pause: the engine puts
 * the pauses between the sentences of a cue (`cueSpeech`). */
export interface Narrator {
  /** The audio and the word times of `sentence`. A sentence with nothing to say is an error. */
  speak(sentence: Sentence): Promise<SentenceSpeech>;
  /** The cue of `sentences` with `pause` seconds between them, measured in its audio, with no samples: what the voice of the
   * browser needs to speak the same. A sentence with nothing to say is an error. */
  measure(sentences: readonly Sentence[], pause: number): Promise<MeasuredCue>;
  /** The predicted time of `sentence` (#1362): the word times and the length from the duration predictor
   * alone, with no sound. `aula check`, `aula timeline` and `aula preview` time every cue with it, whatever
   * the narrator of the video (#1384). It has the G2P of the sentence for the notes of `aula check`. */
  predict(sentence: Sentence): Promise<SentenceTime>;
}

/** A file of a voice that could not be had: its URL, the HTTP status (null when the answer came
 * but its bytes are wrong) and the reason. */
export interface VoiceDownload {
  url: string;
  status: number | null | undefined;
  reason: string;
}

/** The narrators of each language: each entry gives its own. */
export type NarratorCapability = Capability<"narrator", Narrators>;

/** The narrators of one process: a command asks for the narrator of the language of each project. */
export interface Narrators {
  /** The narrator of `language`: its live voice. */
  of(language: NarrationLanguage): Narrator;
  /** Gets the files of the live voice of `language` into the models folder, and checks their size and
   * SHA-256. A Left is the file that could not be had: `aula` reports it as `voice-download` at the
   * project's AulaVideo call. */
  files(language: NarrationLanguage): Promise<Either<VoiceDownload, void>>;
}

/** The error of a sentence with nothing to say. */
const silent = (...sentences: readonly Sentence[]): never => {
  throw new Error(
    `Nothing to say: ${JSON.stringify(sentences.map(({ plain }) => plain).join(" "))} has no spoken sounds`,
  );
};

/** The narrator of `language` in this thread: its live voice (`voice-files` of the engine). The model loads
 * on the first sentence, one time for each thread. */
export function liveNarrator(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  language: NarrationLanguage,
): Narrator {
  const loaded = (): Promise<ReturnType<EngineClient["tts"]["TtsModel"]["load"]>> =>
    once(capabilities, `live-voice:${language}`, async () => {
      const client = await textEngine(capabilities, language);
      const file = client.site.voiceFiles(language)[0] ?? fault(`no weight file for ${language}`, "report it");
      const weights = await capabilities.assets.hosted(file);
      if (weights._tag === "Left") throw new Error(weights.left);
      return client.tts.TtsModel.load(weights.right);
    });
  return {
    speak: async (sentence) => {
      const spoken = (await loaded()).speakSentence(sentence, language);
      return spoken.tag === "ok" ? spoken.val : silent(sentence);
    },
    measure: async (sentences, pause) => {
      const measured = (await loaded()).measureCue([...sentences], pause, language);
      return measured.tag === "ok" ? measured.val : silent(...sentences);
    },
    predict: async (sentence) => (await loaded()).timeSentence(sentence, language),
  };
}

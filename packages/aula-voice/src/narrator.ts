// The narrators of the voices, with no platform in them: aula-voice on aula's engine, and the Phonon
// voices on their runtime. Each loads on its first sentence from the files of `assets.hosted` (the CLI:
// the asset cache; a worker of the page: the bytes that the page downloaded), so a sentence gives the
// same samples in a command and in the browser. The narrator of each voice is kept in `runStorage`.

import type { NarrationLanguage } from "@beff/aula";
import type { Capabilities, Capability } from "@beff/diy";
import {
  type AssetsCapability,
  catalogVoice,
  type Either,
  getCatalogMemoized,
  getEngineMemoized,
  type RunStorageCapability,
  type Sentence,
  type SentenceSpeech,
  type SentenceTime,
} from "aula-engine";

import { getAulaVoiceNarratorMemoized } from "./speech-narrator.ts";
import { getPhononNarratorMemoized, type PhononCapability } from "./phonon.ts";

/** A narrator: the speech of one sentence, and its predicted time. Each family of voices gives one. A
 * narrator gets no pause: the engine puts the pauses between the sentences of a cue (`cueSpeech`). */
export interface Narrator {
  /** The audio and the word times of `sentence`. A sentence with nothing to say is an error. */
  speak(sentence: Sentence): Promise<SentenceSpeech>;
  /** The predicted time of `sentence` (#1362): the word times and the length from aula-voice's duration
   * predictor alone, with no sound and with no other voice (a Phonon narrator gives the time of its
   * reference, aula-voice). `aula check`, `aula timeline` and `aula preview` time every cue with it,
   * whatever the voice of the run (#1384). It has the G2P of the sentence for the notes of `aula check`. */
  predict(sentence: Sentence): Promise<SentenceTime>;
}

/** A file of a voice that could not be had: its URL, the HTTP status (null when the answer came
 * but its bytes are wrong) and the reason. */
export interface VoiceDownload {
  url: string;
  status: number | null | undefined;
  reason: string;
}

/** The narrators of each voice: each entry gives its own. */
export type NarratorCapability = Capability<"narrator", Narrators>;

/** The narrators of one process: a command asks for the narrator of each project's voice. */
export interface Narrators {
  /** The narrator of `voice` speaking `language` (`"en"` by default): an aula voice of the
   * language has its own weight file, and the language gives its G2P (#1429). */
  of(voice: string, language: NarrationLanguage): Narrator;
  /** Gets the files of `voice` speaking `language` and of aula-voice into the models folder, and
   * checks their size and SHA-256. A Left is the file that could not be had: `aula` reports it as
   * `voice-download` at the project's AulaVideo call. */
  files(voice: string, language: NarrationLanguage): Promise<Either<VoiceDownload, void>>;
}

/** The narrator of `voice` speaking `language` in this thread, kept in `runStorage`: aula-voice,
 * or a Phonon voice. The Phonon voices share one runtime, and the voices of one model share that
 * model: the runtime loads one time in a thread, and the weights of each model are in its memory
 * one time. A Phonon voice speaks the language of its model only: the engine's `voice-files`
 * gives `voice-language` for another. */
export function voiceNarrator(
  capabilities: Capabilities<AssetsCapability | PhononCapability | RunStorageCapability>,
  voice: string,
  language: NarrationLanguage,
): Narrator {
  const narrator = async (): Promise<Narrator> => {
    // `voice-unknown` or `voice-language` when the voice cannot speak the language.
    (await getEngineMemoized(capabilities)).site.voiceFiles(voice, language);
    const { family } = catalogVoice(await getCatalogMemoized(capabilities), voice);
    return family === "aula"
      ? getAulaVoiceNarratorMemoized(capabilities, voice, language)
      : getPhononNarratorMemoized(capabilities, voice, language);
  };
  return {
    speak: async (sentence) => (await narrator()).speak(sentence),
    predict: async (sentence) => (await narrator()).predict(sentence),
  };
}

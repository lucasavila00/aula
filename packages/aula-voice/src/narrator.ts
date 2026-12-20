// The narrators of the voices, with no platform in them: aula-voice on aula's engine, and the Phonon
// voices on their runtime. Each loads on its first cue from the files of `assets.hosted` (the CLI:
// the asset cache; a worker of the page: the bytes that the page downloaded), so a cue gives the
// same bytes in Node and in the browser. The narrator of each voice is kept in `runStorage`.

import type { NarrationLanguage } from "@beff/aula";
import type { Capabilities, Capability } from "@beff/diy";
import {
  type AssetsCapability,
  catalogVoice,
  type CueKey,
  type Either,
  fault,
  getCatalogMemoized,
  getEngineMemoized,
  type RunStorageCapability,
} from "aula-engine";

import type { SpeechTiming, Timing } from "./aula-voice.ts";
import { getAulaVoiceNarratorMemoized } from "./speech-narrator.ts";
import { getPhononNarratorMemoized, type PhononCapability } from "./phonon.ts";

/** Speech of one cue: mono samples at `sampleRate`, and its clock in samples from its start (the
 * engine paces it). */
export interface Speech {
  samples: Float32Array;
  sampleRate: number;
  /** The sample where each word of the cue starts. */
  words: Uint32Array | null | undefined;
  /** The number of words that the narrator spoke (the runs of its phonemes with a sound): a
   * number is its words. */
  spoken?: number | null | undefined;
  /** The sample where the samples of each sentence of the cue start: before the first sound of
   * the sentence, with its margin. A wait for the first word of a sentence goes there. Undefined
   * for a narrator that keeps no margins (a fake of the tests): then a wait goes at its word, and
   * at the start of the speech for the first word. */
  sentences: Uint32Array | null | undefined;
  /** The sample of the first sound of each sentence. Undefined as `sentences`. */
  sounds?: Uint32Array | null | undefined;
}

/** How a cue is paced: the first word of each sentence (`ScriptCue.sentences`), and the seconds
 * from the last sound of a sentence to the first sound of the next (`ScriptCue.sentencePause`). */
export interface SentencePace {
  sentences: ArrayLike<number>;
  sentencePause: number;
}

/** The engine's text of the cue `words` at the pace `pace`. */
export const cueText = (
  words: readonly string[],
  pace: SentencePace,
): { words: string[]; sentences: Uint32Array; sentencePause: number } => ({
  words: [...words],
  sentences: Uint32Array.from(pace.sentences),
  sentencePause: pace.sentencePause,
});

/** The text of a cue beside its words: `plain`, `sentences` and `sentencePause` of the script
 * cue. A voice that reads text (#934) speaks `plain`; aula-voice reads the phonemes of `words`.
 * Each voice paces the sentences (`SentencePace`). */
export interface TextCue extends SentencePace {
  plain: readonly string[];
}

/** The key of the cue `words` (`text`) of `voice` in `language` (none: the predicted clock): the
 * key of a kept cue time in Node, and of a finished cue of the cloud voice on aula-cloud (its
 * `voice` is then the voice of the install). The engine hashes it (`cueHash`). */
export function cueKeyOf(
  voice: string | null | undefined,
  language: NarrationLanguage,
  words: readonly string[],
  text: TextCue,
): CueKey {
  const { plain, sentences, sentencePause } = text;
  return {
    ...(voice == null ? {} : { voice }),
    language,
    words: [...words],
    plain: [...plain],
    sentences: Uint32Array.from(sentences),
    sentencePause,
  };
}

/** A narrator: the speech of a cue, and its clock (`speechNarrator`). Each family of voices gives one
 * (`narrator`). The speech has no silence before its first sound or after its last sound, and
 * `text.sentencePause` seconds from the last sound of a sentence to the first sound of the next. */
export interface Narrator {
  /** The audio and the word times of `words` (the words of a cue, `ScriptCue.words`). */
  speak(words: readonly string[], text: TextCue): Promise<Speech>;
  /** The word times and the length of `words`: the clock of `speak`, read from its speech. */
  time(words: readonly string[], text: TextCue): Promise<Timing>;
  /** Like `time`, as a value: `no-speech` when the cue has no phonemes or no spoken sound.
   * It times with the voice of the cue; the checks use `predict`. */
  tryTime(words: readonly string[], text: TextCue): Promise<SpeechTiming>;
  /** Like `tryTime`, on the predicted clock (#1362): the word times and the length of `words` from
   * aula-voice's duration predictor alone, with no sound and with no other voice (a Phonon
   * narrator gives the clock of its reference, aula-voice). `aula check`, `aula timeline` and
   * `aula preview` time every cue with it, whatever the voice of the run (#1384). Its clock has
   * the G2P of the cue for the notes of `aula check` (`Timing.cue`). */
  predict(words: readonly string[], text: TextCue): Promise<SpeechTiming>;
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
 * or a Phonon voice. A cloud voice is an error: only the player of aula-cloud speaks it
 * (`cloudNarrator` of cloud.ts). The Phonon voices share one runtime, and the voices of one model share that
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
    const { provider } = catalogVoice(await getCatalogMemoized(capabilities), voice);
    if (provider === "cloud") return fault(`only aula-cloud speaks ${voice}`, "give a voice of aula");
    return provider === "aula"
      ? getAulaVoiceNarratorMemoized(capabilities, voice, language)
      : getPhononNarratorMemoized(capabilities, voice, language);
  };
  return {
    speak: async (words, text) => (await narrator()).speak(words, text),
    time: async (words, text) => (await narrator()).time(words, text),
    tryTime: async (words, text) => (await narrator()).tryTime(words, text),
    predict: async (words, text) => (await narrator()).predict(words, text),
  };
}

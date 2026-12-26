// What a narrator is. The narrators of the commands are in `aula-voice.ts` of the CLI: they run aula-voice
// (crates/aula-voice-tts) in native code.

import type { NarrationLanguage } from "@beff/aula";
import type { Capability } from "@beff/diy";
import type { Either, MeasuredCue, Sentence, SentenceSpeech, SentenceTime } from "aula-engine";

/** A narrator: the speech of one sentence, and its predicted time. A narrator gets no pause: the engine puts
 * the pauses between the sentences of a cue (`cueSpeech`). */
export interface Narrator {
  /** The audio and the word times of `sentence`. A sentence with nothing to say is an error. */
  speak(sentence: Sentence): Promise<SentenceSpeech>;
  /** The predicted time of `sentence` (#1362): the word times and the length from the duration predictor
   * alone, with no sound. `aula check`, `aula timeline` and `aula preview` time every cue with it, whatever
   * the narrator of the video (#1384). It has the G2P of the sentence for the notes of `aula check`. */
  predict(sentence: Sentence): Promise<SentenceTime>;
}

/** A narrator that also measures: what `aula build` saves for the voice of the browser. */
export interface MeasuringNarrator extends Narrator {
  /** The cue of `sentences` with `pause` seconds between them, measured in its audio, with no samples: the clock of the
   * cue, and what the voice of the browser needs to speak it on this clock. A sentence with nothing to say is an error. */
  measure(sentences: readonly Sentence[], pause: number): Promise<MeasuredCue>;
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
  of(language: NarrationLanguage): MeasuringNarrator;
  /** Gets the files of the live voice of `language` into the models folder, and checks their size and
   * SHA-256. A Left is the file that could not be had: `aula` reports it as `voice-download` at the
   * project's AulaVideo call. */
  files(language: NarrationLanguage): Promise<Either<VoiceDownload, void>>;
}

/** The error of a sentence that a narrator cannot speak. */
export const nothingToSay = (sentence: Sentence): Error =>
  new Error(`Nothing to say: ${JSON.stringify(sentence.plain)} has no spoken sounds`);

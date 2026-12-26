// What a narrator is. The narrators of the commands are in `aula-voice.ts` of the CLI: they run aula-voice
// (crates/aula-voice-tts) in native code.

import type { NarrationLanguage } from "@beff/aula";
import type { Capability } from "@beff/diy";
import type {
  Diagnostic,
  Either,
  MeasuredCue,
  Script,
  ScriptCue,
  Sentence,
  SentenceSpeech,
  VideoText,
} from "aula-engine";

/** The narration script of a video: its cues, and the problems of its text. */
export type VideoScript = Omit<Script, "cues"> & { readonly cues: ScriptCue[][] };

/** A narrator: the script of a video, the speech of one sentence, and the measure of a cue. */
export interface Narrator {
  /** The narration script of a video from its written text (`videoText`): the words of each cue with their readings. A
   * word that the narrator cannot read is a problem of the text. */
  script(text: VideoText): Promise<VideoScript>;
  /** The audio and the word times of `sentence`. A sentence with nothing to say is an error. */
  speak(sentence: Sentence): Promise<SentenceSpeech>;
  /** The cue of `sentences` with `pause` seconds between them, measured in its audio, with no samples: the clock of the
   * cue, and what the voice of the browser needs to speak it on this clock: `aula build` saves it. A sentence with nothing to say is an error. */
  measure(sentences: readonly Sentence[], pause: number): Promise<MeasuredCue>;
}

/** The narrators of each language: each entry gives its own. */
export type NarratorCapability = Capability<"narrator", Narrators>;

/** The narrators of one process: a command asks for the narrator of the language of each project. */
export interface Narrators {
  /** The narrator of `language`: its live voice. */
  of(language: NarrationLanguage): Narrator;
  /** Gets the weight file of the live voice of `language` into the asset cache, and checks its
   * SHA-256. A Left is the `voice-download` error of the file that could not be had: `aula` reports it at the
   * project's AulaVideo call. */
  files(language: NarrationLanguage): Promise<Either<Diagnostic, null | undefined>>;
}

// What a narrator is. The narrators of the commands are in `aula-voice.ts` of the CLI: they run aula-voice
// (crates/aula-voice-tts) in native code.

import type { NarrationLanguage } from "@beff/aula";
import type { Capability } from "@beff/diy";
import type { CueTime, Either, MeasuredCue, Script, ScriptCue, Sentence, SentenceSpeech, VideoText } from "aula-engine";

/** The narration script of a video: its cues, and the problems of its text. */
export type VideoScript = Omit<Script, "cues"> & { readonly cues: ScriptCue[][] };

/** A narrator: the script of a video, the speech of one sentence, and the times of a cue. */
export interface Narrator {
  /** The narration script of a video from its written text (`videoText`): the words of each cue with their readings. A
   * word that the narrator cannot read is a problem of the text. */
  script(text: VideoText): Promise<VideoScript>;
  /** The audio and the word times of `sentence`. A sentence with nothing to say is an error. */
  speak(sentence: Sentence): Promise<SentenceSpeech>;
  /** The predicted time of the cue of `sentences` with `pause` seconds between them (#1362), or null when a sentence has
   * nothing to say: the word times and the length from the duration predictor alone, with no sound. `aula check`, `aula
   * timeline` and `aula preview` time every cue with it, whatever the narrator of the video (#1384). */
  predict(sentences: readonly Sentence[], pause: number): Promise<CueTime | null | undefined>;
  /** The cue of `sentences` with `pause` seconds between them, measured in its audio, with no samples: the clock of the
   * cue, and what the voice of the browser needs to speak it on this clock: `aula build` saves it. A sentence with nothing to say is an error. */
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
  of(language: NarrationLanguage): Narrator;
  /** Gets the weight file of the live voice of `language` into the asset cache, and checks its
   * SHA-256. A Left is the file that could not be had: `aula` reports it as `voice-download` at the
   * project's AulaVideo call. */
  files(language: NarrationLanguage): Promise<Either<VoiceDownload, null | undefined>>;
}

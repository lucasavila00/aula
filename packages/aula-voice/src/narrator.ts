// What a narrator is. The narrators of the commands are in `aula-voice.ts` of the CLI. The program speaks and measures the
// sentences itself (crates/aula-runtime/src/voice.rs).

import type { NarrationLanguage } from "@beff/aula";
import type { Capability } from "@beff/diy";
import type { Script, ScriptCue, VideoText } from "aula-engine";

/** The narration script of a video: its cues, and the problems of its text. */
export type VideoScript = Omit<Script, "cues"> & { readonly cues: ScriptCue[][] };

/** A narrator: it reads the texts of a language. */
export interface Narrator {
  /** The narration script of a video from its written text (`videoText`): the words of each cue with their readings. A
   * word that the narrator cannot read is a problem of the text. */
  script(text: VideoText): Promise<VideoScript>;
}

/** The narrators of each language: each entry gives its own. */
export type NarratorCapability = Capability<"narrator", Narrators>;

/** The narrators of one process: a command asks for the narrator of the language of each project. */
export interface Narrators {
  /** The narrator of `language`. */
  of(language: NarrationLanguage): Narrator;
}

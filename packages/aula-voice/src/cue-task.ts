// The cue task of the player's worker pool (`aula-project`): one cue of the narration, made by the
// narrator of the worker (one instance of the voice for each worker, loaded on its first cue). The page
// splits the narration into cues and joins their results in the order of the script. Each cue gives the
// same bytes on any worker and with any pool size.

import type { Capabilities, Capability } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import type { Timing } from "./aula-voice.ts";
import type { Narrators, Speech, TextCue } from "./narrator.ts";

/** The narrators of the worker of a cue task: one for each voice, loaded on its first cue. */
type NarratorCapability = Capability<"narrator", Pick<Narrators, "of">>;
/** What a cue task uses: the narrator of its worker. */
type CueTaskCapabilities = Capabilities<NarratorCapability>;

/** One cue: the words of a script cue (`ScriptCue.words`), the voice that speaks it, the
 * language of the video it belongs to, and the text of the cue (`plain`,
 * `sentences` and `sentencePause`). */
export interface Cue {
  words: readonly string[];
  voice: string;
  language: NarrationLanguage;
  text: TextCue;
}

/** The speech of a cue: its samples and its word times. */
export function speak(capabilities: CueTaskCapabilities, cue: Cue): Promise<Speech> {
  return capabilities.narrator.of(cue.voice, cue.language).speak(cue.words, cue.text);
}

/** The clock of a cue, with no samples. */
export function time(capabilities: CueTaskCapabilities, cue: Cue): Promise<Timing> {
  return capabilities.narrator.of(cue.voice, cue.language).time(cue.words, cue.text);
}

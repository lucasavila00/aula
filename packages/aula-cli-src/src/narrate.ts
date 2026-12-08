// Narration of a video's script (the engine's `narrationScript`: the cues of each chapter) for one
// `aula export`: @beff/aula-narration narrates it with the CLI's narrator, and this
// module prints each cue. It gives the audio and the narration of each chapter; the caller puts
// the waits of the drawing into the audio and writes it. It is the narration of `aula web`: each
// cue is spoken alone, and `joinChapter` places it.

import type { Capabilities } from "@beff/diy";
import { type NarratedChapter, type Narrator, narrateScript } from "@beff/aula-narration";
import type { ScriptCue } from "@beff/aula-core/text";

import type { LogCapability } from "./capabilities.ts";

/** Narrates the script `chapters` with `narrator`: the audio and the narration of each chapter. */
export function narrate(
  capabilities: Capabilities<LogCapability>,
  narrator: Narrator,
  chapters: readonly (readonly ScriptCue[])[],
): Promise<NarratedChapter[]> {
  return narrateScript(
    (words, text) => narrator.speak(words, text),
    chapters,
    (spoken, count, cue) => {
      capabilities.log.out(`[${String(spoken)}/${String(count)}] Narrating: ${cue.text.slice(0, 70)}`);
    },
  );
}

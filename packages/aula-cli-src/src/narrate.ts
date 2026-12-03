// Narration of a video's script (the engine's `narrationScript`: the cues of each chapter) for one
// `aula export`: @beff/aula-narration narrates it with the CLI's narrator, and this
// module prints each cue. It gives the audio and the narration of each chapter; the caller puts
// the waits of the drawing into the audio and writes it. It is the narration of `aula web`: each
// cue is spoken alone, and `joinChapter` places it. The caller holds the host's heavy lock.

import type { Capabilities } from "@beff/diy";
import { type NarratedChapter, narrateScript } from "@beff/aula-narration";
import type { ScriptCue } from "@beff/aula/text";

import type { NarratorCapability, LogCapability } from "./capabilities.ts";

/** Narrates the script `chapters`: the audio and the narration of each chapter. */
export function narrate(
  capabilities: Capabilities<NarratorCapability | LogCapability>,
  chapters: readonly (readonly ScriptCue[])[],
): Promise<NarratedChapter[]> {
  return narrateScript(
    (words, speed) => capabilities.narrator.speak(words, speed),
    chapters,
    (spoken, count, cue) => {
      capabilities.log.out(`[${String(spoken)}/${String(count)}] Narrating: ${cue.text.slice(0, 70)}`);
    },
  );
}

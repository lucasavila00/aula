// Narration of a video's script (the engine's `narrationScript`: the cues of each chapter) for one
// `aula export`: aula-voice narrates it with the CLI's narrator, and this
// module prints each cue. It gives the audio and the narration of each chapter; the caller puts
// the waits of the drawing into the audio and writes it. It is the narration of `aula web`: each
// cue is spoken alone, and `joinChapter` places it.

import type { LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import { type NarratedChapter, type Narrator, narrateScript } from "aula-voice";
import type { EngineClient, ScriptCue } from "aula-engine";


/** Narrates the script `chapters` with `narrator`: the audio and the narration of each chapter. */
export function narrate(
  capabilities: Capabilities<LogCapability>,
  engine: EngineClient,
  narrator: Narrator,
  chapters: readonly (readonly ScriptCue[])[],
): Promise<NarratedChapter[]> {
  return narrateScript(
    engine,
    (words, text) => narrator.speak(words, text),
    chapters,
    (spoken, count, cue) => {
      capabilities.log.out(`[${String(spoken)}/${String(count)}] Narrating: ${cue.text.slice(0, 70)}`);
    },
  );
}

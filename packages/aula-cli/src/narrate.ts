// Narration of a video's script (the engine's `narrationScript`: the cues of each chapter) for one
// `aula export`: aula-voice narrates it with the CLI's narrator, and this
// module prints each cue. It gives the audio and the narration of each chapter; the caller puts
// the waits of the drawing into the audio and writes it. It is the narration of `aula dev`: each
// cue is spoken alone, and `joinChapter` places it.

import type { LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import { type NarratedChapter, type Narrator, narrateScript } from "aula-voice";
import { type AssetsCapability, getEngineMemoized, type RunStorageCapability, type ScriptCue } from "aula-engine";

/** Narrates the script `chapters` with `narrator`: the audio and the narration of each chapter. */
export async function narrate(
  capabilities: Capabilities<AssetsCapability | LogCapability | RunStorageCapability>,
  narrator: Pick<Narrator, "speak">,
  chapters: readonly (readonly ScriptCue[])[],
): Promise<NarratedChapter[]> {
  const engine = await getEngineMemoized(capabilities);
  return await narrateScript(
    capabilities,
    (words, text) => narrator.speak(words, text),
    chapters,
    (spoken, count, cue) => {
      const line = engine.engine.exportLine({ tag: "narrating", val: { spoken, count, text: cue.text } });
      capabilities.log.progress?.(line);
    },
  );
}

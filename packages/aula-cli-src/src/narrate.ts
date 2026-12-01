// Narration of a video's script (the engine's `narrationScript`: the cues of each chapter) with
// @beff/aula-narration and the narrator, for one `aula export`: it gives the audio and the
// narration of each chapter. It is the narration of `aula web`: each cue is spoken alone, and
// `joinChapter` places it. The caller holds the host's heavy lock.

import type { Capabilities } from "@beff/diy";
import { joinChapter, type NarratedChapter, type Speech } from "@beff/aula-narration";
import type { ScriptCue } from "@beff/aula/text";

import type { NarratorCapability, LogCapability } from "./capabilities.ts";

/** The speech of one cue: the one call of the narrator in `aula export`. */
const speak = (capabilities: Capabilities<NarratorCapability>, cue: ScriptCue): Promise<Speech> =>
  capabilities.narrator.speak(cue.text, cue.speed);

/** Narrates the script `chapters`: the audio and the narration of each chapter. */
export async function narrate(
  capabilities: Capabilities<NarratorCapability | LogCapability>,
  chapters: readonly (readonly ScriptCue[])[],
): Promise<NarratedChapter[]> {
  const count = chapters.reduce((sum, c) => sum + c.length, 0);
  let spoken = 0;
  const narrated = [];
  for (const cues of chapters) {
    const speeches: Speech[] = [];
    for (const cue of cues) {
      spoken += 1;
      capabilities.log.out(`[${String(spoken)}/${String(count)}] Narrating: ${cue.text.slice(0, 70)}`);
      speeches.push(await speak(capabilities, cue));
    }
    narrated.push(joinChapter(cues, speeches));
  }
  if (!narrated.some((c) => c.narration.sampleRate > 0)) throw new Error("the script has no cues");
  return narrated;
}

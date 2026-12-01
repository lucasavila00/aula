// Narration of a video's script (the engine's `narrationScript`: the cues of each chapter) for one
// `aula export`: @beff/aula-narration narrates it with the narrator (src/kokoro.ts), and this
// module prints each cue and writes the audio to a WAV file. It is the narration of `aula web`:
// each cue is spoken alone, and `joinChapter` places it. The caller holds the host's heavy lock.

import type { Capabilities } from "@beff/diy";
import { narrateScript, wav } from "@beff/aula-narration";
import type { Narration, ScriptCue } from "@beff/aula/text";

import type { FsCapability, NarratorCapability, LogCapability } from "./capabilities.ts";

/** Narrates the script `chapters` into the WAV file `audio`; returns the narration of each chapter. */
export async function narrate(
  capabilities: Capabilities<FsCapability | NarratorCapability | LogCapability>,
  chapters: readonly (readonly ScriptCue[])[],
  audio: string,
): Promise<Narration[]> {
  const narrated = await narrateScript(capabilities.narrator, chapters, (spoken, count, cue) => {
    capabilities.log.out(`[${String(spoken)}/${String(count)}] Narrating: ${cue.text.slice(0, 70)}`);
  });
  const { samples, sampleRate } = narrated;
  await capabilities.fs.writeFile(audio, wav(samples, sampleRate));
  capabilities.log.out(`Narrated ${(samples.length / sampleRate / 60).toFixed(1)} minutes`);
  return narrated.narrations;
}

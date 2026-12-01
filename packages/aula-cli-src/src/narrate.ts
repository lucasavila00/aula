// Narration of a video's script (the engine's `narrationScript`: the cues of each chapter) with
// @beff/aula-narration and Kokoro (src/kokoro.ts), for one `aula export`: it writes the audio of
// the chapters, one after the other, to a WAV file and gives the narration of each chapter. It is
// the narration of `aula web`: each cue is spoken alone, and `joinChapter` places it. The caller
// holds the host's heavy lock.

import type { Capabilities } from "@beff/diy";
import { joinChapter, type Speech } from "@beff/aula-narration";
import type { Narration, ScriptCue } from "@beff/aula/text";

import type { FsCapability, NarratorCapability, LogCapability } from "./capabilities.ts";
import { wav } from "./media.ts";

/** The speech of one cue: the one call of the narrator in `aula export`. */
const speak = (capabilities: Capabilities<NarratorCapability>, cue: ScriptCue): Promise<Speech> =>
  capabilities.narrator.speak(cue.text, cue.speed);

/** Narrates the script `chapters` into the WAV file `audio`; returns the narration of each chapter. */
export async function narrate(
  capabilities: Capabilities<FsCapability | NarratorCapability | LogCapability>,
  chapters: readonly (readonly ScriptCue[])[],
  audio: string,
): Promise<Narration[]> {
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
  const samples = new Float32Array(narrated.reduce((sum, c) => sum + c.samples.length, 0));
  let at = 0;
  for (const c of narrated) {
    samples.set(c.samples, at);
    at += c.samples.length;
  }
  const rate = narrated.find((c) => c.narration.sampleRate > 0)?.narration.sampleRate ?? 0;
  if (rate === 0) throw new Error("the script has no cues");
  await capabilities.fs.writeFile(audio, wav(samples, rate));
  capabilities.log.out(`Narrated ${(samples.length / rate / 60).toFixed(1)} minutes`);
  return narrated.map((c) => c.narration);
}

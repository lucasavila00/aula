// Narration of a video's script (the engine's `narrationScript`: the title, then each chapter's
// heading and paragraphs) with @beff/aula-narration and Kokoro (src/kokoro.ts), for one
// `aula render`: it writes the audio to a WAV file and gives the cues, the chapters and the word
// timings. The caller holds the host's heavy lock.

import type { Capabilities } from "@beff/diy";
import { chaptersOf, narrateCues, wav } from "@beff/aula-narration";
import type { ScriptCue } from "@beff/aula/text";

import type { FsCapability, KokoroCapability, LogCapability } from "./capabilities.ts";
import type { Narration } from "./narration.ts";
import { parseNarration } from "./narration.ts";

/** Narrates the script `cues` into the WAV file `audio`; returns the narration. */
export async function narrate(
  capabilities: Capabilities<FsCapability | KokoroCapability | LogCapability>,
  cues: readonly ScriptCue[],
  audio: string,
): Promise<Narration> {
  if (!cues.length) throw new Error("the script has no cues");
  const narrated = await narrateCues(
    (text, speed) => capabilities.kokoro.speak(text, speed),
    cues,
    (index) => {
      const text = cues[index]?.text.slice(0, 70) ?? "";
      capabilities.log.out(`[${String(index + 1)}/${String(cues.length)}] Narrating: ${text}`);
    },
  );
  const duration = narrated.samples.length / narrated.sampleRate;
  await capabilities.fs.writeFile(audio, wav(narrated.samples, narrated.sampleRate));
  capabilities.log.out(`Narrated ${(duration / 60).toFixed(1)} minutes (${capabilities.kokoro.backend})`);
  return parseNarration(
    JSON.stringify({
      sample_rate: narrated.sampleRate,
      duration_seconds: Math.round(duration * 1000) / 1000,
      cues: narrated.cues,
      chapters: chaptersOf(narrated),
    }),
  );
}

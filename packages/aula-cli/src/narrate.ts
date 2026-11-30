// Narration of a video's script (the engine's `narrationScript`: the title, then each chapter's
// heading and paragraphs) with @beff/aula-narration and Kokoro (src/kokoro.ts), for one
// `aula render`: it writes the audio to a WAV file and gives the cues, the chapters and the word
// timings. The caller holds the host's heavy lock.

import type { Capabilities } from "@beff/diy";
import { chaptersOf, narrateCues } from "@beff/aula-narration";
import type { ScriptCue } from "@beff/aula/text";

import type { FsCapability, KokoroCapability, LogCapability } from "./capabilities.ts";
import type { Narration } from "./narration.ts";
import { parseNarration } from "./narration.ts";

/** A mono 16-bit PCM WAV file of `samples` (clipped to [-1, 1]) at `rate`. */
function wav(samples: Float32Array, rate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string): void => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    view.setInt16(44 + i * 2, Math.round(Math.min(1, Math.max(-1, sample)) * 32767), true);
  });
  return bytes;
}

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

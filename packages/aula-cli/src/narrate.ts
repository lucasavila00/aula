// Narration of a video's script (the engine's `narrationScript`: the cues of each chapter) with
// @beff/aula-narration and Kokoro (src/kokoro.ts), for one `aula render`: it writes the audio of
// the chapters, one after the other, to a WAV file and gives the narration of each chapter. The
// caller holds the host's heavy lock.

import type { Capabilities } from "@beff/diy";
import { narrateChapter } from "@beff/aula-narration";
import type { Narration, ScriptCue } from "@beff/aula/text";

import type { FsCapability, KokoroCapability, LogCapability } from "./capabilities.ts";

/** Narrates the script `chapters` into the WAV file `audio`; returns the narration of each chapter. */
export async function narrate(
  capabilities: Capabilities<FsCapability | KokoroCapability | LogCapability>,
  chapters: readonly (readonly ScriptCue[])[],
  audio: string,
): Promise<Narration[]> {
  const count = chapters.reduce((sum, c) => sum + c.length, 0);
  if (count === 0) throw new Error("the script has no cues");
  const narrated = [];
  let spoken = 0;
  for (const cues of chapters) {
    narrated.push(
      await narrateChapter(
        (text, speed) => capabilities.kokoro.speak(text, speed),
        cues,
        (index) => {
          const text = cues[index]?.text.slice(0, 70) ?? "";
          capabilities.log.out(`[${String(spoken + index + 1)}/${String(count)}] Narrating: ${text}`);
        },
      ),
    );
    spoken += cues.length;
  }
  const samples = new Float32Array(narrated.reduce((sum, c) => sum + c.samples.length, 0));
  let at = 0;
  for (const c of narrated) {
    samples.set(c.samples, at);
    at += c.samples.length;
  }
  const rate = narrated[0]?.narration.sampleRate ?? 0;
  await capabilities.fs.writeFile(audio, wav(samples, rate));
  capabilities.log.out(`Narrated ${(samples.length / rate / 60).toFixed(1)} minutes (${capabilities.kokoro.backend})`);
  return narrated.map((c) => c.narration);
}

/** A mono 16-bit PCM WAV file of `samples` (clipped to [-1, 1]) at `rate`. */
function wav(samples: Float32Array, rate: number): Uint8Array<ArrayBuffer> {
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

// Narration of a video's script (the engine's `narrationScript`: the title, then each chapter's
// heading and paragraphs) with @beff/lonim-narration and Kokoro on the CPU (src/kokoro.ts). It
// writes `narration.wav` and `narration.meta.json` (the cues, the chapters and the word
// timings). The caller holds the host's heavy lock.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { chaptersOf, MODEL, narrateCues, REVISION, VOICE } from "@beff/lonim-narration";

import type { ClockCapability, FsCapability, KokoroCapability, LogCapability } from "./capabilities.ts";
import { Parsers } from "./parsers.ts";

/** `m:ss`, or `h:mm:ss` from one hour. */
export function clock(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const rest = String(total % 60).padStart(2, "0");
  return hours ? `${String(hours)}:${String(minutes).padStart(2, "0")}:${rest}` : `${String(minutes)}:${rest}`;
}

/** A mono 16-bit PCM WAV file of `samples` (clipped to [-1, 1]) at `rate`. */
export function wav(samples: Float32Array, rate: number): Uint8Array {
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

/** Narrates the script `json` (written to `source`) into the folder `destination`. A failure
 * leaves the previous outputs in place. */
export async function narrate(
  capabilities: Capabilities<ClockCapability | FsCapability | KokoroCapability | LogCapability>,
  source: string,
  json: string,
  destination: string,
): Promise<void> {
  const { cues } = Parsers.NarrationScript.parse(JSON.parse(json));
  if (!cues.length) throw new Error(`${source}: the script has no cues`);
  const started = capabilities.clock.now();
  const elapsed = (): number => (capabilities.clock.now() - started) / 1000;
  // The text still to speak stands in for the audio still to narrate.
  const total = cues.reduce((sum, cue) => sum + cue.text.length, 0);
  let done = 0;
  const narrated = await narrateCues(
    (text, speed) => capabilities.kokoro.speak(text, speed),
    cues,
    true,
    (index) => {
      const cue = cues[index];
      if (!cue) return;
      const left = done ? clock((elapsed() / done) * (total - done)) : "?";
      const line = `Narrating ${String(index + 1)}/${String(cues.length)}: ${cue.text.slice(0, 70)}`;
      capabilities.log.out(`[${clock(elapsed())} elapsed, ${left} left] ${line}`);
      done += cue.text.length;
    },
  );
  const duration = narrated.samples.length / narrated.sampleRate;
  const meta = {
    model: MODEL,
    model_revision: REVISION,
    precision: "float32",
    voice: VOICE,
    language: "en-gb",
    sample_rate: narrated.sampleRate,
    backend: capabilities.kokoro.backend,
    word_timings: "kokoro phoneme durations",
    source,
    duration_seconds: Math.round(duration * 1000) / 1000,
    elapsed_seconds: Math.round(elapsed() * 1000) / 1000,
    cues: narrated.cues,
    chapters: chaptersOf(narrated),
  };
  // Publish only a complete rendition: write both files, then move them in place.
  const draft = path.join(destination, ".narration");
  await capabilities.fs.rm(draft, { recursive: true, force: true });
  await capabilities.fs.mkdir(draft, { recursive: true });
  await capabilities.fs.writeFile(path.join(draft, "narration.wav"), wav(narrated.samples, narrated.sampleRate));
  await capabilities.fs.writeFile(path.join(draft, "narration.meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
  for (const name of ["narration.wav", "narration.meta.json"]) {
    await capabilities.fs.rename(path.join(draft, name), path.join(destination, name));
  }
  await capabilities.fs.rm(draft, { recursive: true, force: true });
  capabilities.log.out(
    `Saved ${path.join(destination, "narration.wav")} (${(duration / 60).toFixed(1)} minutes; ${elapsed().toFixed(1)}s elapsed)`,
  );
}

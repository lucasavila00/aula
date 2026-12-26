// The stored output of ONNX Runtime for one release of a voice: `onnx-output/<release>.f32`.
// scripts/onnx-output.ts makes the file, and test/release.test.ts compares the engine with it.
//
// The file is a list of little-endian float32 values: the count of the tokens, the tokens, the
// duration of each token in frames, the mel levels of the spectrum (`levels`: MEL_BANDS of each
// frame), and the audio.
import { readFile, writeFile } from "node:fs/promises";

import { MEL_BANDS } from "./mel.ts";

interface OnnxOutput {
  ids: readonly number[];
  durations: readonly number[];
  levels: Float32Array;
  audio: Float32Array;
}

/** The file of the release `release`. */
const place = (release: string): URL => new URL(`../onnx-output/${release}.f32`, import.meta.url);

/** The stored output for the release `release`. */
export async function readOnnxOutput(release: string): Promise<OnnxOutput> {
  const values = new Float32Array(new Uint8Array(await readFile(place(release))).buffer);
  const tokens = 1 + values[0];
  const durations = Array.from(values.subarray(tokens, 2 * tokens - 1));
  const frames = durations.reduce((sum, d) => sum + d, 0);
  const audio = 2 * tokens - 1 + frames * MEL_BANDS;
  return {
    ids: Array.from(values.subarray(1, tokens)),
    durations,
    levels: values.slice(2 * tokens - 1, audio),
    audio: values.slice(audio),
  };
}

/** Writes the stored output for the release `release`. */
export async function writeOnnxOutput(release: string, out: OnnxOutput): Promise<void> {
  const values = [out.ids.length, ...out.ids, ...out.durations, ...out.levels, ...out.audio];
  await writeFile(place(release), new Uint8Array(Float32Array.from(values).buffer));
}

// The Kokoro v1.0 files that every narrator runs: the ONNX export that also returns each
// token's duration, at full precision, with the British English voice `bf_emma`. The CLI runs
// it on ONNX Runtime's CPU provider (the reproducible reference), the web app on WebGPU.

import type { Voice } from "./kokoro.ts";

/** The Hugging Face repository of the export, and its pinned revision. */
export const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";
export const REVISION = "dd4401a9add81ac692d20e240d22ec9dda82cc29";
/** The voice. */
export const VOICE = "bf_emma";

/** The files of the model, by their path in the repository. */
export const FILES = {
  model: "onnx/model.onnx",
  tokenizer: "tokenizer.json",
  voice: `voices/${VOICE}.bin`,
} as const;

/** Kokoro's duration predictor: the part of `FILES.model` from `input_ids`, `style` and `speed`
 * to `durations`, with no decoder. It is
 * `onnx.utils.extract_model(model, out, ["input_ids", "style", "speed"], ["durations"])` (onnx
 * 1.19.1) of the pinned model, hosted on a release of aula, with its SHA-256. */
export const PREDICTOR = {
  file: "kokoro-v1.0-durations.onnx",
  url: "https://github.com/lucasavila00/aula/releases/download/kokoro-v1.0-durations/kokoro-v1.0-durations.onnx",
  sha256: "3433a1bb34e3f2b075030195a8f2ddd836fe1ab248f71138d8b8d0142597f89f",
} as const;

/** The URL of a file of the pinned model. */
export const fileUrl = (file: string): string => `https://huggingface.co/${MODEL}/resolve/${REVISION}/${file}`;

/** The part of `tokenizer.json` that the narration reads: phoneme to token id. */
export interface KokoroTokenizer {
  model: { vocab: Record<string, number> };
}

/** The voice of the tokenizer and the voice file (32-bit little-endian floats). */
export function voiceOf(tokenizer: KokoroTokenizer, voiceFile: Uint8Array): Voice {
  const view = new DataView(voiceFile.buffer, voiceFile.byteOffset, voiceFile.byteLength);
  const styles = Float32Array.from({ length: voiceFile.byteLength >> 2 }, (_, i) => view.getFloat32(i * 4, true));
  return { vocab: new Map(Object.entries(tokenizer.model.vocab)), styles };
}

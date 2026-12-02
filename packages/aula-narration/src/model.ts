// The Kokoro v1.0 files that every backend of Kokoro reads: the tokenizer and the British English
// voice `bf_emma` of the ONNX export that also returns each token's duration. The web app runs
// that export on WebGPU. The CLI runs Kokoro on MLX, with the MLX weights of
// `narration/kokoro_mlx.py`, and reads only the tokenizer and the voice here.

import type { Voice } from "./kokoro.ts";

/** The Hugging Face repository of the export, and its pinned revision. */
export const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";
export const REVISION = "dd4401a9add81ac692d20e240d22ec9dda82cc29";
/** The voice. */
export const VOICE = "bf_emma";

/** The files that the pipeline reads, by their path in the repository. */
export const FILES = {
  tokenizer: "tokenizer.json",
  voice: `voices/${VOICE}.bin`,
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

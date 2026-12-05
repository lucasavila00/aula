// The checks of the conversion of the raw model. packages/tts-tests/test/release.test.ts checks its
// output on the pinned release (in CI).
import { expect, test } from "vitest";

import { im2colLen, im2colWeight, packFloats, packedLen, studentWeightFile } from "./avw.ts";

const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

const SETTINGS = {
  sample_rate: 24_000,
  hop: 300,
  n_fft: 1200,
  channels: 192,
  heads: 4,
  feedforward: 640,
  kernel: 7,
  encoder_layers: 4,
  prosody_layers: 2,
  acoustic_layers: 5,
  predictor_channels: 128,
  head_channels: 256,
  head_inner: 768,
  head_kernel: 7,
  head_blocks: 1,
  vocab_size: 2,
  f0_min: 50,
  f0_max: 600,
  pitch_reference_hz: 200,
  harmonic_limit: 0.2083,
  head: "convnext-src",
  source_phase: "seeded",
  source_aperiodic: true,
};
const config = (settings: object = SETTINGS, format = "aula-voice-raw"): Uint8Array =>
  encode({ format, format_version: 1, student_config: settings, tokens: { vowel_ids: [1] } });

/** A safetensors file with the tensors `shapes`, all zero. Optional `dtypes` pick F16 or F32. */
function safetensors(shapes: Record<string, number[]>, dtypes: Record<string, "F16" | "F32"> = {}): Uint8Array {
  const header: Record<string, unknown> = { __metadata__: { format: "pt" } };
  let at = 0;
  for (const [name, shape] of Object.entries(shapes)) {
    const dtype = dtypes[name] ?? "F32";
    const size = shape.reduce((a, b) => a * b, 1) * (dtype === "F16" ? 2 : 4);
    header[name] = { dtype, shape, data_offsets: [at, at + size] };
    at += size;
  }
  const text = encode(header);
  const file = new Uint8Array(8 + text.length + at);
  new DataView(file.buffer).setBigUint64(0, BigInt(text.length), true);
  file.set(text, 8);
  return file;
}

const SMALL = safetensors({ "tokens.weight": [2, 192], "voices.weight": [1, 192], "head.blocks.0.gamma": [256] });

test("a config of another format or with other settings is an error", () => {
  expect(() => studentWeightFile(SMALL, config(SETTINGS, "other"))).toThrow('"aula-voice-raw", version 1');
  expect(() => studentWeightFile(SMALL, config({ ...SETTINGS, hop: 256 }))).toThrow("hop 256; the engine needs 300");
});

test("a missing tensor, an unknown tensor or a cut file is an error", () => {
  expect(() => studentWeightFile(SMALL, config())).toThrow('no tensor "encoder.blocks.0.norm1.weight"');
  const extra = safetensors({ "tokens.weight": [2, 192], "voices.weight": [1, 192], "critic.weight": [1] });
  expect(() => studentWeightFile(extra, config({ ...SETTINGS, head_blocks: 0 }))).toThrow("critic.weight");
  expect(() => studentWeightFile(SMALL.subarray(0, 100), config())).toThrow("truncated");
});

test("an F16 tensor is accepted (missing later tensors still fail for the same reason)", () => {
  const mixed = safetensors(
    { "tokens.weight": [2, 192], "voices.weight": [1, 192], "head.blocks.0.gamma": [256] },
    { "head.blocks.0.gamma": "F16" },
  );
  expect(() => studentWeightFile(mixed, config())).toThrow('no tensor "encoder.blocks.0.norm1.weight"');
});

test("pack and im2col match the engine's float counts", () => {
  expect(packedLen(3, 1)).toBe(24);
  expect(packedLen(128, 1)).toBe(1024);
  expect(im2colLen(3, 192, 128)).toBe(packedLen(3 * 192, 128));
  const w = Float32Array.of(1, 2, 3, 4, 5, 6);
  const packed = packFloats(w, 2, 3);
  expect(packed.length).toBe(packedLen(2, 3));
  expect([...packed.subarray(0, 3)]).toEqual([1, 2, 3]);
  const conv = im2colWeight(w, 2, 1, 3);
  expect(conv.length).toBe(im2colLen(2, 1, 3));
});

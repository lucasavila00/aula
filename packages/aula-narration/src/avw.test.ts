// The checks of the conversion of the raw model. packages/tts-tests/test/release.test.ts checks its
// output on the pinned release (in CI).
import { expect, test } from "vitest";

import { studentWeightFile } from "./avw.ts";

const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

const SETTINGS = {
  sample_rate: 24_000,
  hop: 300,
  n_fft: 1200,
  head_fft: 600,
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
  harmonic_limit: 0.1042,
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
  expect(() => studentWeightFile(SMALL, config({ ...SETTINGS, harmonic_limit: 0.2083 }))).toThrow(
    "harmonic_limit 0.2083; the engine needs 0.1042",
  );
});

test("a model whose head window is not the engine's is an error", () => {
  const { head_fft: _, ...before } = SETTINGS;
  expect(() => studentWeightFile(SMALL, config(before))).toThrow("head_fft undefined; the engine needs 600");
  expect(() => studentWeightFile(SMALL, config({ ...SETTINGS, head_fft: 1200 }))).toThrow(
    "head_fft 1200; the engine needs 600",
  );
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

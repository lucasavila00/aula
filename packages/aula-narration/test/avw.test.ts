// The checks of the conversion of the raw model. packages/tts-tests/test/release.test.ts checks its
// output on the pinned release (in CI). The engine checks the settings of config.json when it loads
// the file (crates/aula-voice-tts/src/config.rs; packages/tts-tests/test/release-config.test.ts).
import { expect, test } from "vitest";

import { studentWeightFile } from "../src/avw.ts";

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
const config = (settings: object, format: string): Uint8Array =>
  encode({ format, format_version: 1, student_config: settings, tokens: { vowel_ids: [1] } });

/** A safetensors file with the tensors `shapes`, all zero. Optional `dtypes` pick F16 or F32. */
function safetensors(shapes: Record<string, number[]>, dtypes: Record<string, "F16" | "F32">): Uint8Array {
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

const SMALL = safetensors({ "tokens.weight": [2, 192], "voices.weight": [1, 192], "head.blocks.0.gamma": [256] }, {});

test("a config of another format or with no student_config is an error, from the parser's errors", () => {
  expect(() => studentWeightFile(SMALL, config(SETTINGS, "other"))).toThrow(
    'config.json is not valid: format: expected "aula-voice-raw"',
  );
  const none = encode({ format: "aula-voice-raw", format_version: 1, tokens: { vowel_ids: [1] } });
  expect(() => studentWeightFile(SMALL, none)).toThrow("config.json is not valid: student_config: expected object");
  const noVocab = encode({
    format: "aula-voice-raw",
    format_version: 1,
    student_config: { head_blocks: 1 },
    tokens: { vowel_ids: [1] },
  });
  expect(() => studentWeightFile(SMALL, noVocab)).toThrow("student_config.vocab_size: expected number");
  const badVowels = encode({
    format: "aula-voice-raw",
    format_version: 1,
    student_config: SETTINGS,
    tokens: { vowel_ids: [-1] },
  });
  expect(() => studentWeightFile(SMALL, badVowels)).toThrow("tokens.vowel_ids[0]");
});

test("a missing tensor, an unknown tensor or a cut file is an error", () => {
  expect(() => studentWeightFile(SMALL, config(SETTINGS, "aula-voice-raw"))).toThrow(
    'no tensor "encoder.blocks.0.norm1.weight"',
  );
  const extra = safetensors({ "tokens.weight": [2, 192], "voices.weight": [1, 192], "critic.weight": [1] }, {});
  expect(() => studentWeightFile(extra, config({ ...SETTINGS, head_blocks: 0 }, "aula-voice-raw"))).toThrow(
    "critic.weight",
  );
  expect(() => studentWeightFile(SMALL.subarray(0, 100), config(SETTINGS, "aula-voice-raw"))).toThrow("truncated");
});

test("a tensor that is not F32 is an error", () => {
  const mixed = safetensors(
    { "tokens.weight": [2, 192], "voices.weight": [1, 192], "head.blocks.0.gamma": [256] },
    { "head.blocks.0.gamma": "F16" },
  );
  expect(() => studentWeightFile(mixed, config(SETTINGS, "aula-voice-raw"))).toThrow(
    'the tensor "head.blocks.0.gamma" is not F32',
  );
});

/** A safetensors file with the raw header `header` (JSON) and `data` after it. */
function rawSafetensors(header: unknown, dataLength: number): Uint8Array {
  const text = encode(header);
  const file = new Uint8Array(8 + text.length + dataLength);
  new DataView(file.buffer).setBigUint64(0, BigInt(text.length), true);
  file.set(text, 8);
  return file;
}

test("a malformed tensor entry is an error from the parser, naming the tensor and the path", () => {
  const entry = { dtype: "F32", shape: [1], data_offsets: [0, 4] };
  expect(() =>
    studentWeightFile(
      rawSafetensors({ "tokens.weight": { ...entry, shape: [-1] } }, 8),
      config(SETTINGS, "aula-voice-raw"),
    ),
  ).toThrow('the tensor "tokens.weight" is not valid: shape[0]: expected number with format "count"');
  expect(() =>
    studentWeightFile(
      rawSafetensors({ "tokens.weight": { ...entry, data_offsets: [0] } }, 8),
      config(SETTINGS, "aula-voice-raw"),
    ),
  ).toThrow('the tensor "tokens.weight" is not valid: data_offsets[1]');
  expect(() =>
    studentWeightFile(
      rawSafetensors({ "tokens.weight": { shape: [1], data_offsets: [0, 4] } }, 8),
      config(SETTINGS, "aula-voice-raw"),
    ),
  ).toThrow('the tensor "tokens.weight" is not valid: dtype: expected string');
  expect(() => studentWeightFile(rawSafetensors([1, 2], 8), config(SETTINGS, "aula-voice-raw"))).toThrow(
    "the header of model.safetensors is not an object: expected object",
  );
  // Valid entry, but its offsets do not fit its shape: the conversion's own check.
  expect(() =>
    studentWeightFile(
      rawSafetensors({ "tokens.weight": { ...entry, shape: [2] } }, 8),
      config(SETTINGS, "aula-voice-raw"),
    ),
  ).toThrow('the data offsets of "tokens.weight" do not fit its shape or the file');
});

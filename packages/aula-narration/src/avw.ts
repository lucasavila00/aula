// The engine's weight file of the aula-voice narrator, made from the raw files of its release.
//
// aula-voice releases the raw model: a safetensors file (tensors by their PyTorch names: the
// student's state dict; each tensor is F32) and `config.json` (format "aula-voice-raw" 1:
// the student's settings, `student_config`, and the token table's facts, `tokens`, with the vowel
// ids). The engine (aula-voice-tts) reads its own format, the weight file "AVW1"
// (crates/aula-voice-tts/src/weights.rs). This module makes that file. It is a port of aula-voice's
// `aula_voice/engine_weights.py` for the student (no longer in aula-voice), but it reads the raw
// tensors, not the ONNX export. The header also keeps config.json's `student_config`: the engine
// checks it against its constants when it loads the file (aula issue #792).
//
// The file: "AVW1", a u32 header length, a JSON header, zeros to a multiple of 16 bytes, then the
// tensors in the engine's order as float32, each padded with zeros to 16 bytes. Layouts: a linear weight [in, out], a convolution [kernel, in, out], a
// depthwise convolution [kernel, channels].
//
// The callers check the SHA-256 of the raw files before, and of the result after (`AULA_VOICE_*`),
// so the input is the pinned release and the output is the pinned weight file. This module is
// pure.

import { describeDecodeErrors, Parsers } from "./parsers.ts";

/** The names of a transformer stack's tensors. */
function stack(prefix: string, layers: number): string[] {
  const names: string[] = [];
  for (let b = 0; b < layers; b++) {
    const p = `${prefix}.blocks.${String(b)}`;
    for (const part of [
      "norm1.weight",
      "norm1.bias",
      "attention.qkv.weight",
      "attention.qkv.bias",
      "attention.out.weight",
      "attention.out.bias",
      "norm2.weight",
      "norm2.bias",
      "depthwise.weight",
      "depthwise.bias",
      "expand.weight",
      "expand.bias",
      "project.weight",
      "project.bias",
    ]) {
      names.push(`${p}.${part}`);
    }
  }
  return [...names, `${prefix}.norm.weight`, `${prefix}.norm.bias`];
}

/** The raw names of the student's tensors in the engine's order (`order("student")` of
 * engine_weights.py, without the prefix `model.`), and last the vowel table. */
function order(headBlocks: number): string[] {
  const predictor = ["conv1", "norm1", "conv2", "norm2", "out"].flatMap((part) => [
    `duration.${part}.weight`,
    `duration.${part}.bias`,
  ]);
  const head = ["head.embed.weight", "head.embed.bias", "head.norm_in.weight", "head.norm_in.bias"];
  for (let b = 0; b < headBlocks; b++) {
    const p = `head.blocks.${String(b)}`;
    for (const part of ["depthwise", "norm", "expand", "project"])
      head.push(`${p}.${part}.weight`, `${p}.${part}.bias`);
    head.push(`${p}.gamma`);
  }
  head.push(
    "head.norm_out.weight",
    "head.norm_out.bias",
    "head.out.weight",
    "head.out.bias",
    "head.source_in.weight",
    "head.source_in.bias",
  );
  return [
    "tokens.weight",
    "voices.weight",
    ...stack("encoder", 4),
    ...predictor,
    "frame_voices.weight",
    "frame_position.weight",
    "frame_position.bias",
    ...stack("prosody_stack", 2),
    "prosody_head.weight",
    "prosody_head.bias",
    "prosody_projection.weight",
    "prosody_projection.bias",
    ...stack("acoustic_stack", 5),
    ...head,
    "vowel_tokens",
  ];
}

/** One raw float32 tensor: its shape and its little-endian bytes. */
interface Raw {
  shape: number[];
  bytes: Uint8Array;
}

/** `n` rounded up to a multiple of 16. */
const pad = (n: number): number => Math.ceil(n / 16) * 16;

/** The tensors of a safetensors file, by name. Each tensor must be F32. The header and each
 * tensor entry are validated by Beff (`parsers.ts`): a malformed entry's error names the tensor
 * and Beff's path and message. The offsets' fit to the shape and the file, and the F32 dtype,
 * are the conversion's own checks on the validated numbers. */
function readSafetensors(file: Uint8Array): Map<string, Raw> {
  if (file.length < 8) throw new Error("model.safetensors is truncated in its header length");
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const length = Number(view.getBigUint64(0, true));
  if (8 + length > file.length) throw new Error("model.safetensors is truncated in its header");
  const json: unknown = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + length)));
  const parsedHeader = Parsers.SafetensorsHeader.safeParse(json);
  if (!parsedHeader.success) {
    throw new Error(`the header of model.safetensors is not an object: ${describeDecodeErrors(parsedHeader.errors)}`);
  }
  const data = file.subarray(8 + length);
  const tensors = new Map<string, Raw>();
  for (const [name, entry] of Object.entries(parsedHeader.data)) {
    if (name === "__metadata__") continue;
    const parsedTensor = Parsers.SafetensorTensor.safeParse(entry);
    if (!parsedTensor.success) {
      throw new Error(`the tensor "${name}" is not valid: ${describeDecodeErrors(parsedTensor.errors)}`);
    }
    const { dtype, shape, data_offsets: offsets } = parsedTensor.data;
    if (dtype !== "F32") throw new Error(`the tensor "${name}" is not F32`);
    const [start, end] = offsets;
    const count = shape.reduce((a, b) => a * b, 1);
    if (end - start !== count * 4 || end > data.length) {
      throw new Error(`the data offsets of "${name}" do not fit its shape or the file`);
    }
    tensors.set(name, { shape, bytes: data.subarray(start, end) });
  }
  return tensors;
}

/** `raw` in the engine's layout: a linear weight [out, in] becomes [in, out], a convolution
 * [out, in, kernel] becomes [kernel, in, out], and a depthwise convolution [channels, 1, kernel]
 * becomes [kernel, channels]. Embeddings and vectors stay. The values are moved as bytes. */
function engineLayout(name: string, raw: Raw): Raw {
  const { shape, bytes } = raw;
  const out = new Uint8Array(bytes.length);
  const size = 4;
  const move = (to: number, from: number): void => {
    out.set(bytes.subarray(from * size, from * size + size), to * size);
  };
  const embedding = name.endsWith("tokens.weight") || name.endsWith("voices.weight");
  const [a = 0, b = 0, c = 0] = shape;
  if (shape.length === 3 && b === 1 && name.includes("depthwise")) {
    for (let ch = 0; ch < a; ch++) for (let k = 0; k < c; k++) move(k * a + ch, ch * c + k);
    return { shape: [c, a], bytes: out };
  }
  if (shape.length === 3) {
    for (let o = 0; o < a; o++) {
      for (let i = 0; i < b; i++) for (let k = 0; k < c; k++) move((k * b + i) * a + o, (o * b + i) * c + k);
    }
    return { shape: [c, b, a], bytes: out };
  }
  if (shape.length === 2 && !embedding) {
    for (let o = 0; o < a; o++) for (let i = 0; i < b; i++) move(i * a + o, o * b + i);
    return { shape: [b, a], bytes: out };
  }
  return raw;
}

/** The engine's weight file of the student, from its raw files: the safetensors model and
 * `config.json`. All tensors are float32. */
export function studentWeightFile(model: Uint8Array, config: Uint8Array): Uint8Array<ArrayBuffer> {
  const json: unknown = JSON.parse(new TextDecoder().decode(config));
  const parsedConfig = Parsers.RawModelConfig.safeParse(json);
  if (!parsedConfig.success) {
    throw new Error(`config.json is not valid: ${describeDecodeErrors(parsedConfig.errors)}`);
  }
  // The engine checks these settings against its constants when it loads the file
  // (crates/aula-voice-tts/src/config.rs), so the file keeps them in its header. The parser keeps the
  // whole object (and its key order), so the header bytes below are JSON.stringify of it as before.
  const settings = parsedConfig.data.student_config;
  const tensors = readSafetensors(model);
  const tokens = tensors.get("tokens.weight");
  const voices = tensors.get("voices.weight");
  if (!tokens || !voices) throw new Error("model.safetensors has no tokens.weight or voices.weight");
  const [vocab = 0, channels = 0] = tokens.shape;
  const headBlocks = new Set(
    [...tensors.keys()].filter((n) => n.startsWith("head.blocks.")).map((n) => n.split(".")[2]),
  ).size;
  if (settings.vocab_size !== vocab || settings.head_blocks !== headBlocks) {
    throw new Error("config.json does not match the tensors of model.safetensors (vocab_size, head_blocks)");
  }
  // The vowel tokens: the model keeps their frames voiced. Their table is a buffer of the model, not
  // a parameter, so config.json has it, not model.safetensors. An empty list is valid (v0.2.0 turns
  // the rule off).
  const vowelIds = parsedConfig.data.tokens.vowel_ids;
  if (vowelIds.some((id) => id >= vocab)) {
    throw new Error(`config.json's tokens.vowel_ids must be token ids below ${String(vocab)}`);
  }
  const vowels = new Uint8Array(vocab * 4);
  for (const id of vowelIds) vowels.set(new Uint8Array(Float32Array.of(1).buffer), id * 4);
  const names = order(headBlocks);
  const unused = [...tensors.keys()].filter((name) => !names.includes(name));
  if (unused.length)
    throw new Error(`model.safetensors has tensors that the student does not use: ${unused.join(", ")}`);
  const laid = names.map((name): [string, Raw] => {
    if (name === "vowel_tokens") return [name, { shape: [vocab], bytes: vowels }];
    const raw = tensors.get(name);
    if (!raw) throw new Error(`model.safetensors has no tensor "${name}"`);
    return [`model.${name}`, engineLayout(name, raw)];
  });
  // The header as Python's json.dumps writes it (", " and ": "); `student_config` as JSON.stringify
  // writes it. The bytes are the same on every machine.
  // Each tensor entry is [name, shape, dtype]; the dtype is always "f32".
  const list = laid.map(([name, raw]) => `["${name}", [${raw.shape.join(", ")}], "f32"]`).join(", ");
  const header = new TextEncoder().encode(
    `{"kind": "student", "config": {"vocab": ${String(vocab)}, "voices": ${String(voices.shape[0] ?? 0)}, ` +
      `"channels": ${String(channels)}, "head_blocks": ${String(headBlocks)}}, ` +
      `"student_config": ${JSON.stringify(settings)}, "tensors": [${list}]}`,
  );
  const size = laid.reduce((total, [, raw]) => total + pad(raw.bytes.length), pad(8 + header.length));
  const file = new Uint8Array(size);
  file.set(new TextEncoder().encode("AVW1"));
  new DataView(file.buffer).setUint32(4, header.length, true);
  file.set(header, 8);
  let at = pad(8 + header.length);
  for (const [, raw] of laid) {
    file.set(raw.bytes, at);
    at += pad(raw.bytes.length);
  }
  return file;
}

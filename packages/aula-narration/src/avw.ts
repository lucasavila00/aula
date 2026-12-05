// The engine's weight file of the aula-voice narrator, made from the raw files of its release.
//
// aula-voice releases the raw model: a safetensors file (tensors by their PyTorch names: the
// student's state dict; each tensor is F32 or F16) and `config.json` (format "aula-voice-raw" 1:
// the student's settings, `student_config`, and the token table's facts, `tokens`, with the vowel
// ids). The engine (aula-tts) reads its own format, the weight file "AVW2"
// (crates/aula-tts/src/weights.rs). This module makes that file. It is a port of aula-voice's
// `aula_voice/engine_weights.py` for the student, but it also writes the linear weights already
// MLAS-packed and the three convolutions in im2col+packed layout, so the engine does not re-lay
// them out at load time (issue #624).
//
// The file: "AVW2", a u32 header length, a JSON header, zeros to a multiple of 16 bytes, then the
// tensors in the engine's order, each starting on a 16-byte boundary and padded with zeros to 16
// bytes. Each tensor entry is [name, shape, dtype, layout] with layout "plain", "packed" or
// "im2col". Packed and im2col tensors are always f32. Plain tensors keep the dtype of the raw file
// (f32 or f16).
//
// The callers check the SHA-256 of the raw files before, and of the result after (`AULA_VOICE_*`),
// so the input is the pinned release and the output is the pinned weight file. This module is
// pure.

/** The settings of config.json's `student_config` that the engine has as constants. */
const FIXED: Readonly<Record<string, number>> = {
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
  f0_min: 50,
  f0_max: 600,
  pitch_reference_hz: 200,
  harmonic_limit: 0.2083,
};

/** The head of the v0.2.0 student: seeded source, aperiodic part, ConvNeXt trunk. */
const HEAD = {
  head: "convnext-src",
  source_phase: "seeded",
  source_aperiodic: true,
} as const;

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

/** One raw tensor: its shape, its dtype, and its little-endian bytes. */
interface Raw {
  shape: number[];
  dtype: "f32" | "f16";
  bytes: Uint8Array;
}

const isCount = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0;

/** `value` if it is a list of whole numbers from 0, else null. */
function counts(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const out: number[] = [];
  for (const item of value as unknown[]) {
    if (!isCount(item)) return null;
    out.push(item);
  }
  return out;
}

/** `n` rounded up to a multiple of 16. */
const pad = (n: number): number => Math.ceil(n / 16) * 16;

/** The value of `key` of a JSON object, or undefined. */
function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return (Object.entries(value) as [string, unknown][]).find(([k]) => k === key)?.[1];
}

/** Bytes per element of a safetensors or engine dtype. */
function width(dtype: "f32" | "f16"): number {
  return dtype === "f32" ? 4 : 2;
}

/** MLAS pack strip width (crates/aula-tts/src/kernels.rs). */
const PACK_L = 8;

/** The floats of `pack(k, n)`. */
export function packedLen(k: number, n: number): number {
  return Math.ceil(n / PACK_L) * k * PACK_L;
}

/** A weight [k, n] in strips of 8 columns (bit-identical to aula-tts `pack`). */
export function packFloats(w: Float32Array, k: number, n: number): Float32Array {
  const out = new Float32Array(packedLen(k, n));
  for (let s = 0; s * PACK_L < n; s++) {
    const widthN = Math.min(PACK_L, n - s * PACK_L);
    const strip = s * k * PACK_L;
    for (let kk = 0; kk < k; kk++) {
      for (let j = 0; j < widthN; j++) out[strip + kk * PACK_L + j] = w[kk * n + s * PACK_L + j]!;
    }
  }
  return out;
}

/** The floats of `im2col_weight` for a convolution [kernel, cin, cout]. */
export function im2colLen(kernel: number, cin: number, cout: number): number {
  return packedLen(kernel * cin, cout);
}

/** A convolution [kernel, cin, cout] in im2col order, then packed (aula-tts `im2col_weight`). */
export function im2colWeight(w: Float32Array, kernel: number, cin: number, cout: number): Float32Array {
  const cols = new Float32Array(kernel * cin * cout);
  for (let kx = 0; kx < kernel; kx++) {
    for (let ci = 0; ci < cin; ci++) {
      const from = (kx * cin + ci) * cout;
      const to = (ci * kernel + kx) * cout;
      cols.set(w.subarray(from, from + cout), to);
    }
  }
  return packFloats(cols, kernel * cin, cout);
}

/** Linear weight names that the engine multiplies with `gemm` (must be MLAS-packed in AVW2). */
function isLinearPacked(name: string): boolean {
  return [
    "qkv.weight",
    "attention.out.weight",
    "expand.weight",
    "project.weight",
    "duration.out.weight",
    "frame_position.weight",
    "prosody_head.weight",
    "prosody_projection.weight",
    "head.out.weight",
    "source_in.weight",
  ].some((suffix) => name.endsWith(suffix));
}

/** Convolution weights that the engine uses in im2col+packed form. */
function isIm2col(name: string): boolean {
  return (
    name.endsWith("duration.conv1.weight") ||
    name.endsWith("duration.conv2.weight") ||
    name.endsWith("head.embed.weight")
  );
}

/** Decode little-endian f16 or f32 bytes to float32 values. */
function toFloats(raw: Raw): Float32Array {
  if (raw.dtype === "f32") {
    return new Float32Array(raw.bytes.buffer, raw.bytes.byteOffset, raw.bytes.byteLength / 4);
  }
  const view = new DataView(raw.bytes.buffer, raw.bytes.byteOffset, raw.bytes.byteLength);
  const out = new Float32Array(raw.bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    const bits = view.getUint16(i * 2, true);
    const sign = (bits & 0x8000) << 16;
    const exponent = (bits >> 10) & 0x1f;
    const fraction = bits & 0x3ff;
    let bits32: number;
    if (exponent === 0) {
      if (fraction === 0) bits32 = sign;
      else {
        let e = 127 - 15 + 1;
        let f = fraction;
        while ((f & 0x400) === 0) {
          f <<= 1;
          e -= 1;
        }
        bits32 = sign | (e << 23) | ((f & 0x3ff) << 13);
      }
    } else if (exponent === 31) bits32 = sign | 0x7f800000 | (fraction << 13);
    else bits32 = sign | ((exponent - 15 + 127) << 23) | (fraction << 13);
    out[i] = new Float32Array(new Uint32Array([bits32]).buffer)[0]!;
  }
  return out;
}

/** Encode float32 values as little-endian bytes. */
function fromFloats(values: Float32Array): Uint8Array {
  return new Uint8Array(values.buffer, values.byteOffset, values.byteLength).slice();
}

type Layout = "plain" | "packed" | "im2col";

/** Apply the engine's packed / im2col storage for AVW2. */
function engineStorage(name: string, raw: Raw): { shape: number[]; dtype: "f32" | "f16"; layout: Layout; bytes: Uint8Array } {
  if (isLinearPacked(name)) {
    const [k = 0, n = 0] = raw.shape;
    return { shape: raw.shape, dtype: "f32", layout: "packed", bytes: fromFloats(packFloats(toFloats(raw), k, n)) };
  }
  if (isIm2col(name)) {
    const [kernel = 0, cin = 0, cout = 0] = raw.shape;
    return {
      shape: raw.shape,
      dtype: "f32",
      layout: "im2col",
      bytes: fromFloats(im2colWeight(toFloats(raw), kernel, cin, cout)),
    };
  }
  return { shape: raw.shape, dtype: raw.dtype, layout: "plain", bytes: raw.bytes };
}

/** The tensors of a safetensors file, by name. Each tensor may be F32 or F16. */
function readSafetensors(file: Uint8Array): Map<string, Raw> {
  if (file.length < 8) throw new Error("model.safetensors is truncated in its header length");
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const length = Number(view.getBigUint64(0, true));
  if (8 + length > file.length) throw new Error("model.safetensors is truncated in its header");
  const header: unknown = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + length)));
  if (typeof header !== "object" || header === null || Array.isArray(header)) {
    throw new Error("the header of model.safetensors is not an object");
  }
  const data = file.subarray(8 + length);
  const tensors = new Map<string, Raw>();
  for (const [name, entry] of Object.entries(header) as [string, unknown][]) {
    if (name === "__metadata__") continue;
    const shape = counts(field(entry, "shape"));
    const offsets = counts(field(entry, "data_offsets"));
    const rawDtype = field(entry, "dtype");
    const dtype = rawDtype === "F32" ? "f32" : rawDtype === "F16" ? "f16" : null;
    if (!dtype) throw new Error(`the tensor "${name}" is not F32 or F16`);
    if (!shape || !offsets) throw new Error(`the tensor "${name}" has no shape or data offsets`);
    const [start = 0, end = 0] = offsets;
    const count = shape.reduce((a, b) => a * b, 1);
    const bytesPer = width(dtype);
    if (offsets.length !== 2 || end - start !== count * bytesPer || end > data.length) {
      throw new Error(`the data offsets of "${name}" do not fit its shape or the file`);
    }
    tensors.set(name, { shape, dtype, bytes: data.subarray(start, end) });
  }
  return tensors;
}

/** `raw` in the engine's layout: a linear weight [out, in] becomes [in, out], a convolution
 * [out, in, kernel] becomes [kernel, in, out], and a depthwise convolution [channels, 1, kernel]
 * becomes [kernel, channels]. Embeddings and vectors stay. The values are moved as bytes. */
function engineLayout(name: string, raw: Raw): Raw {
  const { shape, dtype, bytes } = raw;
  const out = new Uint8Array(bytes.length);
  const size = width(dtype);
  const move = (to: number, from: number): void => {
    out.set(bytes.subarray(from * size, from * size + size), to * size);
  };
  const embedding = name.endsWith("tokens.weight") || name.endsWith("voices.weight");
  const [a = 0, b = 0, c = 0] = shape;
  if (shape.length === 3 && b === 1 && name.includes("depthwise")) {
    for (let ch = 0; ch < a; ch++) for (let k = 0; k < c; k++) move(k * a + ch, ch * c + k);
    return { shape: [c, a], dtype, bytes: out };
  }
  if (shape.length === 3) {
    for (let o = 0; o < a; o++) {
      for (let i = 0; i < b; i++) for (let k = 0; k < c; k++) move((k * b + i) * a + o, (o * b + i) * c + k);
    }
    return { shape: [c, b, a], dtype, bytes: out };
  }
  if (shape.length === 2 && !embedding) {
    for (let o = 0; o < a; o++) for (let i = 0; i < b; i++) move(i * a + o, o * b + i);
    return { shape: [b, a], dtype, bytes: out };
  }
  return raw;
}

/** The engine's weight file of the student, from its raw files: the safetensors model and
 * `config.json`. Plain tensors keep the dtype of the raw file; packed and im2col tensors are f32. */
export function studentWeightFile(model: Uint8Array, config: Uint8Array): Uint8Array<ArrayBuffer> {
  const json: unknown = JSON.parse(new TextDecoder().decode(config));
  if (field(json, "format") !== "aula-voice-raw" || field(json, "format_version") !== 1) {
    throw new Error('config.json is not of the format "aula-voice-raw", version 1');
  }
  const settings = field(json, "student_config");
  for (const [key, value] of Object.entries(FIXED)) {
    if (field(settings, key) !== value) {
      throw new Error(
        `config.json has ${key} ${JSON.stringify(field(settings, key))}; the engine needs ${String(value)}`,
      );
    }
  }
  for (const [key, value] of Object.entries(HEAD)) {
    if (field(settings, key) !== value) {
      throw new Error(
        `config.json has ${key} ${JSON.stringify(field(settings, key))}; the engine needs ${JSON.stringify(value)}`,
      );
    }
  }
  const tensors = readSafetensors(model);
  const tokens = tensors.get("tokens.weight");
  const voices = tensors.get("voices.weight");
  if (!tokens || !voices) throw new Error("model.safetensors has no tokens.weight or voices.weight");
  const [vocab = 0, channels = 0] = tokens.shape;
  const headBlocks = new Set(
    [...tensors.keys()].filter((n) => n.startsWith("head.blocks.")).map((n) => n.split(".")[2]),
  ).size;
  if (field(settings, "vocab_size") !== vocab || field(settings, "head_blocks") !== headBlocks) {
    throw new Error("config.json does not match the tensors of model.safetensors (vocab_size, head_blocks)");
  }
  // The vowel tokens: the model keeps their frames voiced. Their table is a buffer of the model, not
  // a parameter, so config.json has it, not model.safetensors. An empty list is valid (v0.2.0 turns
  // the rule off). Always float32.
  const vowelIds = counts(field(field(json, "tokens"), "vowel_ids"));
  if (!vowelIds || vowelIds.some((id) => id >= vocab)) {
    throw new Error(`config.json's tokens.vowel_ids must be token ids below ${String(vocab)}`);
  }
  const vowels = new Uint8Array(vocab * 4);
  for (const id of vowelIds) vowels.set(new Uint8Array(Float32Array.of(1).buffer), id * 4);
  const names = order(headBlocks);
  const unused = [...tensors.keys()].filter((name) => !names.includes(name));
  if (unused.length)
    throw new Error(`model.safetensors has tensors that the student does not use: ${unused.join(", ")}`);
  const laid = names.map((name): [string, ReturnType<typeof engineStorage>] => {
    if (name === "vowel_tokens") {
      return [name, { shape: [vocab], dtype: "f32", layout: "plain", bytes: vowels }];
    }
    const raw = tensors.get(name);
    if (!raw) throw new Error(`model.safetensors has no tensor "${name}"`);
    return [`model.${name}`, engineStorage(name, engineLayout(name, raw))];
  });
  // The header as Python's json.dumps writes it (", " and ": "), so the bytes are stable.
  // Each tensor entry is [name, shape, dtype, layout]: packed/im2col are always f32 (issue #624).
  const list = laid
    .map(
      ([name, raw]) =>
        `["${name}", [${raw.shape.join(", ")}], "${raw.dtype}", "${raw.layout}"]`,
    )
    .join(", ");
  const header = new TextEncoder().encode(
    `{"kind": "student", "config": {"vocab": ${String(vocab)}, "voices": ${String(voices.shape[0] ?? 0)}, ` +
      `"channels": ${String(channels)}, "head_blocks": ${String(headBlocks)}}, "tensors": [${list}]}`,
  );
  const size = laid.reduce((total, [, raw]) => total + pad(raw.bytes.length), pad(8 + header.length));
  const file = new Uint8Array(size);
  file.set(new TextEncoder().encode("AVW2"));
  new DataView(file.buffer).setUint32(4, header.length, true);
  file.set(header, 8);
  let at = pad(8 + header.length);
  for (const [, raw] of laid) {
    file.set(raw.bytes, at);
    at += pad(raw.bytes.length);
  }
  return file;
}

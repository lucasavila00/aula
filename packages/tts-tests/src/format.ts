// The weight file format of the engines ("AVW2", written by avw.ts), for the tests: the names of
// the tensors and the header. It does not depend on an engine.

import { im2colLen, packedLen } from "@beff/aula-narration";

/** How a tensor is stored in the file. */
export type Layout = "plain" | "packed" | "im2col";

/** The header of a weight file. Each tensor is [name, shape, dtype, layout]. */
export interface Header {
  kind: "student";
  config: { vocab: number; voices: number; channels: number; head_blocks: number };
  tensors: [string, number[], "f32" | "f16", Layout][];
}

/** The tensor names of a transformer stack. */
function stack(prefix: string, layers: number): string[] {
  const names: string[] = [];
  for (let b = 0; b < layers; b++) {
    const p = `${prefix}.blocks.${b}`;
    names.push(
      `${p}.norm1.weight`,
      `${p}.norm1.bias`,
      `${p}.attention.qkv.weight`,
      `${p}.attention.qkv.bias`,
      `${p}.attention.out.weight`,
      `${p}.attention.out.bias`,
      `${p}.norm2.weight`,
      `${p}.norm2.bias`,
      `${p}.depthwise.weight`,
      `${p}.depthwise.bias`,
      `${p}.expand.weight`,
      `${p}.expand.bias`,
      `${p}.project.weight`,
      `${p}.project.bias`,
    );
  }
  return [...names, `${prefix}.norm.weight`, `${prefix}.norm.bias`];
}

/** The names of the tensors of a weight file, in order (as aula_voice.engine_weights.order). */
export function tensorNames(headBlocks = 8): string[] {
  const d = "model.duration";
  const predictor = [
    `${d}.conv1.weight`,
    `${d}.conv1.bias`,
    `${d}.norm1.weight`,
    `${d}.norm1.bias`,
    `${d}.conv2.weight`,
    `${d}.conv2.bias`,
    `${d}.norm2.weight`,
    `${d}.norm2.bias`,
    `${d}.out.weight`,
    `${d}.out.bias`,
  ];
  const frames = [
    "model.frame_voices.weight",
    "model.frame_position.weight",
    "model.frame_position.bias",
    ...stack("model.prosody_stack", 2),
    "model.prosody_head.weight",
    "model.prosody_head.bias",
    "model.prosody_projection.weight",
    "model.prosody_projection.bias",
    ...stack("model.acoustic_stack", 5),
  ];
  const head = [
    "model.head.embed.weight",
    "model.head.embed.bias",
    "model.head.norm_in.weight",
    "model.head.norm_in.bias",
  ];
  for (let b = 0; b < headBlocks; b++) {
    const p = `model.head.blocks.${b}`;
    head.push(
      `${p}.depthwise.weight`,
      `${p}.depthwise.bias`,
      `${p}.norm.weight`,
      `${p}.norm.bias`,
      `${p}.expand.weight`,
      `${p}.expand.bias`,
      `${p}.project.weight`,
      `${p}.project.bias`,
      `${p}.gamma`,
    );
  }
  head.push(
    "model.head.norm_out.weight",
    "model.head.norm_out.bias",
    "model.head.out.weight",
    "model.head.out.bias",
    "model.head.source_in.weight",
    "model.head.source_in.bias",
  );
  return [
    "model.tokens.weight",
    "model.voices.weight",
    ...stack("model.encoder", 4),
    ...predictor,
    ...frames,
    ...head,
    "vowel_tokens",
  ];
}

/** The storage layout the engine expects for a tensor name. */
export function expectedLayout(name: string): Layout {
  if (
    [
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
    ].some((suffix) => name.endsWith(suffix))
  ) {
    return "packed";
  }
  if (
    name.endsWith("duration.conv1.weight") ||
    name.endsWith("duration.conv2.weight") ||
    name.endsWith("head.embed.weight")
  ) {
    return "im2col";
  }
  return "plain";
}

/** How many f32 values a tensor occupies in the file. */
export function storedFloats(name: string, shape: number[]): number {
  const layout = expectedLayout(name);
  if (layout === "packed") return packedLen(shape[0]!, shape[1]!);
  if (layout === "im2col") return im2colLen(shape[0]!, shape[1]!, shape[2]!);
  return shape.reduce((a, b) => a * b, 1);
}

/** A check of the fields that the tests read. */
function isHeader(value: unknown): value is Header {
  return (
    typeof value === "object" && value !== null && "kind" in value && "tensors" in value && Array.isArray(value.tensors)
  );
}

/** Reads the header of a weight file; `data` is the byte offset of the first tensor. */
export function readHeader(file: ArrayBuffer): { header: Header; data: number } {
  const bytes = new Uint8Array(file);
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== "AVW2") throw new Error("not an engine weight file");
  const length = new DataView(file).getUint32(4, true);
  const header: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length)));
  if (!isHeader(header)) throw new Error("the header of the weight file is not a header");
  return { header, data: Math.ceil((8 + length) / 16) * 16 };
}

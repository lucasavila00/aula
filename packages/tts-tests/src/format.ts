// The weight file format of the engines ("AVW2", written by `weight_file` of crates/aula-voice-tts),
// for the tests: the names of the tensors and the header of a file with all tensors "f32". It does
// not depend on an engine.

import { parseJson } from "aula-engine";
import { describeDecodeErrors, Parsers } from "./parsers.ts";

/** The header of a weight file. Each tensor is [name, shape, dtype]. */
export interface Header {
  kind: "student";
  config: { vocab: number; voices: number; channels: number; head_blocks: number };
  /** The settings of the model's config.json, which the engine checks against its constants. */
  student_config: Record<string, unknown>;
  tensors: [string, number[], "f32"][];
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

/** The tensor names of a layer. */
const layer = (name: string) => [`${name}.weight`, `${name}.bias`];

/** The tensor names of a network that samples (`prosody` or `durations` "flow"). */
function flow(p: string): string[] {
  const blocks = [0, 1, 2, 3].flatMap((b) => [
    ...["attention.qkv", "attention.out", "depthwise", "expand", "project"].flatMap((name) =>
      layer(`${p}.blocks.${String(b)}.${name}`),
    ),
    `${p}.blocks.${String(b)}.time`,
  ]);
  return [
    ...["states", "curves", "time1", "time2"].flatMap((name) => layer(`${p}.${name}`)),
    ...blocks,
    ...layer(`${p}.norm`),
    ...layer(`${p}.out`),
    `${p}.mean`,
    `${p}.scale`,
  ];
}

/** The names of the tensors of a weight file, in order (as aula_voice.engine_weights.order). `config` is the
 * `student_config`. */
export function tensorNames(headBlocks: number, config: Readonly<Record<string, unknown>>): string[] {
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
    ...(config["prosody"] === "flow"
      ? flow("model.prosody_flow")
      : ["model.prosody_head.weight", "model.prosody_head.bias"]),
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
    ...(config["durations"] === "flow" ? flow("model.duration_flow") : predictor),
    ...frames,
    ...head,
    "vowel_tokens",
  ];
}

/** Reads the header of a weight file; `data` is the byte offset of the first tensor. The header
 * JSON is outside data, so Beff validates it (`parsers.ts`): a malformed header's error is built
 * from Beff's errors (path and message). */
export function readHeader(file: ArrayBuffer): { header: Header; data: number } {
  const bytes = new Uint8Array(file);
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== "AVW2") throw new Error("not an engine weight file");
  const length = new DataView(file).getUint32(4, true);
  const json = parseJson(new TextDecoder().decode(bytes.subarray(8, 8 + length)));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.AvwHeader.safeParse(json.right);
  if (!parsed.success) {
    throw new Error(`the header of the weight file is not a header: ${describeDecodeErrors(parsed.errors)}`);
  }
  return { header: parsed.data, data: Math.ceil((8 + length) / 16) * 16 };
}

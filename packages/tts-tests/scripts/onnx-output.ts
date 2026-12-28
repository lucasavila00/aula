// Writes the output of ONNX Runtime that crates/aula-site/tests/voice_releases.rs compares the engine with:
// `<release>.f32` beside that test, which has the form of the file. Run it for each new release of the English
// voice, commit the new file and delete the old one:
//
//   node packages/tts-tests/scripts/onnx-output.ts
//
// First set the tag of the release and the SHA-256 of its `model.onnx`. ONNX Runtime needs about
// a minute to open the model: no test does it.
//
// The reference is ONNX Runtime's plain graph. Its optimized graph drifts from its own plain graph,
// so a comparison with it measures ONNX Runtime and not the engine.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import * as ort from "onnxruntime-web";

import { levels } from "../src/mel.ts";

const RELEASE = "v0.0.15-george";
/** The SHA-256 of the ONNX export of the release. */
const MODEL = "6810782882b766d5bf05eaebfe09cc13b1fa1280f7a5d66077ea8164f8946a29";

/** The phonemes of "Why does the move wait? It starts on the first word of its say, and not before.", the cue of the test. */
const PHONEMES = "wˈaɪ dəz ðə mˈuːv wˈeɪt? ɪt stˈɑːts ɒn ðə fˈɜːst wˈɜːd əv ɪts sˈeɪ, ənd nˈɒt bɪfˈɔː.";

/** The tensor of the graph with the spectrum that the model asks for (`Engine::spectrum` of crates/aula-voice-tts):
 * the input of the split into its three parts. */
const SPECTRUM = "/Add_752_output_0";

/** A protobuf field with bytes. */
const field = (id: number, body: readonly number[]): number[] => [(id << 3) | 2, body.length, ...body];

/** The graph `onnx` with the output `SPECTRUM` too. A protobuf message that is appended to
 * another adds its values to it, so this appends a model that has only the output. */
function withSpectrum(onnx: Uint8Array): Uint8Array {
  const name = field(1, [...new TextEncoder().encode(SPECTRUM)]);
  // ModelProto.graph (7), GraphProto.output (12), ValueInfoProto.name (1).
  return Uint8Array.from([...onnx, ...field(7, field(12, name))]);
}

const tokenizer: { model: { vocab: Readonly<Record<string, number>> } } = JSON.parse(
  await readFile(new URL("../../dev-scripts/fixtures/kokoro-tokenizer.json", import.meta.url), "utf8"),
);
const tokens = Array.from(PHONEMES, (symbol) => {
  const id = tokenizer.model.vocab[symbol];
  if (id == null) throw new Error(`the tokenizer has no ${symbol}`);
  return id;
});
const ids = [0, ...tokens, 0];

const url = `https://github.com/lucasavila00/aula-voice/releases/download/${RELEASE}/model.onnx`;
const model = new Uint8Array(await (await fetch(url)).arrayBuffer());
if (createHash("sha256").update(model).digest("hex") !== MODEL) throw new Error(`${url} has another SHA-256`);
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(withSpectrum(model), {
  executionProviders: ["wasm"],
  graphOptimizationLevel: "disabled",
});
const out = await session.run({
  input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
  voice: new ort.Tensor("int64", BigInt64Array.of(0n), [1]),
  // The engine always speaks at speed 1 (issue #527).
  speed: new ort.Tensor("float32", Float32Array.of(1), [1]),
});
const audio = out["audio"]?.data;
const durations = out["durations"]?.data;
const spectrum = out[SPECTRUM]?.data;
if (!(audio instanceof Float32Array) || !(durations instanceof BigInt64Array) || !(spectrum instanceof Float32Array)) {
  throw new Error("the graph has no audio, durations or spectrum");
}
const values = [ids.length, ...ids, ...Array.from(durations, Number), ...levels(spectrum), ...audio];
const file = new URL(`../../../crates/aula-site/tests/${RELEASE}.f32`, import.meta.url);
await writeFile(file, new Uint8Array(Float32Array.from(values).buffer));

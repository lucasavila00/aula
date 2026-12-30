// Writes the output of ONNX Runtime that crates/aula-voices/tests/voice_releases.rs compares the engine with:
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

const RELEASE = "v0.0.21-george";
/** The SHA-256 of the ONNX export of the release. */
const MODEL = "b3d3a360bb3d87c8b9429866f75ec8ed173747f6cb185207140affa8989fefda";

/** The phonemes of "Why does the move wait? It starts on the first word of its say, and not before.", the cue of the test. */
const PHONEMES = "wˈaɪ dəz ðə mˈuːv wˈeɪt? ɪt stˈɑːts ɒn ðə fˈɜːst wˈɜːd əv ɪts sˈeɪ, ənd nˈɒt bɪfˈɔː.";

/** The pieces of its words and marks in the vocabulary of the language model of the voice, one for each, with the start and
 * the end. */
const PIECES = [
  101, 2339, 2515, 1996, 2693, 3524, 1029, 2009, 4627, 2006, 1996, 2034, 2773, 1997, 2049, 2360, 1010, 1998, 2025, 2077,
  1012, 102,
];

/** The tensor of the graph with the spectrum that the model asks for (`Engine::spectrum` of crates/aula-voice-tts):
 * the input of the split into its three parts. */
const SPECTRUM = "/Add_756_output_0";

/** A protobuf field with bytes. */
const field = (id: number, body: readonly number[]): number[] => [(id << 3) | 2, body.length, ...body];

/** The graph `onnx` with the output `SPECTRUM` too. A protobuf message that is appended to
 * another adds its values to it, so this appends a model that has only the output. */
function withSpectrum(onnx: Uint8Array): Uint8Array {
  const name = field(1, [...new TextEncoder().encode(SPECTRUM)]);
  // ModelProto.graph (7), GraphProto.output (12), ValueInfoProto.name (1).
  return Uint8Array.from(Buffer.concat([onnx, Uint8Array.from(field(7, field(12, name)))]));
}

const tokenizer: { model: { vocab: Readonly<Record<string, number>> } } = JSON.parse(
  await readFile(
    new URL("../../../crates/aula-voice-tts/tests/fixtures/kokoro-tokenizer.json", import.meta.url),
    "utf8",
  ),
);
const tokens = Array.from(PHONEMES, (symbol) => {
  const id = tokenizer.model.vocab[symbol];
  if (id == null) throw new Error(`the tokenizer has no ${symbol}`);
  return id;
});
const ids = [0, ...tokens, 0];
/** The number of the word or the mark of each token, from 1, or 0 for none: each word and each mark has one place. */
let word = 0;
const words = Array.from(PHONEMES, (symbol, at) => {
  if (symbol === " ") return 0;
  if ((PHONEMES[at - 1] ?? " ") === " " || ",.?".includes(symbol)) word += 1;
  return word;
});
const row = (numbers: readonly number[]) =>
  new ort.Tensor("int64", BigInt64Array.from(numbers, BigInt), [1, numbers.length]);

const url = `https://github.com/lucasavila00/aula-voice/releases/download/${RELEASE}/model.onnx`;
const model = new Uint8Array(await (await fetch(url)).arrayBuffer());
if (createHash("sha256").update(model).digest("hex") !== MODEL) throw new Error(`${url} has another SHA-256`);
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(withSpectrum(model), {
  executionProviders: ["wasm"],
  graphOptimizationLevel: "disabled",
});
const out = await session.run({
  input_ids: row(ids),
  voice: new ort.Tensor("int64", BigInt64Array.of(0n), [1]),
  // The engine always speaks at speed 1 (issue #527).
  speed: new ort.Tensor("float32", Float32Array.of(1), [1]),
  pieces: row(PIECES),
  piece_words: row(PIECES.map((_, at) => (at === PIECES.length - 1 ? 0 : at))),
  words: row([0, ...words, 0]),
});
const audio = out["audio"]?.data;
const durations = out["durations"]?.data;
const spectrum = out[SPECTRUM]?.data;
if (!(audio instanceof Float32Array) || !(durations instanceof BigInt64Array) || !(spectrum instanceof Float32Array)) {
  throw new Error("the graph has no audio, durations or spectrum");
}
const lengths = Array.from(durations, Number);
const hop = audio.length / lengths.reduce((sum, frames) => sum + frames, 0);
const values = [ids.length, ...ids, ...lengths, ...levels(spectrum, hop), ...audio];
const file = new URL(`../../../crates/aula-voices/tests/${RELEASE}.f32`, import.meta.url);
await writeFile(file, new Uint8Array(Float32Array.from(values).buffer));

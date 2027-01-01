// Writes the output of ONNX Runtime that crates/aula-voices/tests/voice_releases.rs compares the engine with:
// `<release>.f32` beside that test, which has the form of the file. Run it for each new release of the English
// voice with the path of the new file, commit the new file and delete the old one:
//
//   node packages/aula-cli/scripts/onnx-output.ts crates/aula-voices/tests/<release>.f32
//
// First set the tag of the release and the SHA-256 of its `model.onnx`. ONNX Runtime needs about
// a minute to open the model: no test does it.
//
// The reference is ONNX Runtime's plain graph. Its optimized graph drifts from its own plain graph,
// so a comparison with it measures ONNX Runtime and not the engine.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";

import * as ort from "onnxruntime-web";

import { levels } from "../test/voice/mel.ts";

const RELEASE = "v0.0.25-george";
/** The SHA-256 of the ONNX export of the release. */
const MODEL = "b6c8150be22b415f3350b14bd388ecc0495d0804b56299ce8b2cd595ba33a3e8";

/** The phonemes of "Why does the move wait? It starts on the first word of its say, and not before.", the cue of the test. */
const PHONEMES = "wˈaɪ dəz ðə mˈuːv wˈeɪt? ɪt stˈɑːts ɒn ðə fˈɜːst wˈɜːd əv ɪts sˈeɪ, ənd nˈɒt bɪfˈɔː.";

/** The numbers of the phonemes in the vocabulary of the model (`crates/aula-voice-tts/src/tokens.rs`). */
const TOKENS = [
  65, 156, 43, 102, 16, 46, 83, 68, 16, 81, 83, 16, 55, 156, 63, 158, 64, 16, 65, 156, 47, 102, 62, 6, 16, 102, 62, 16,
  61, 62, 156, 69, 158, 62, 61, 16, 71, 56, 16, 81, 83, 16, 48, 156, 87, 158, 61, 62, 16, 65, 156, 87, 158, 46, 16, 83,
  64, 16, 102, 62, 61, 16, 61, 156, 47, 102, 3, 16, 83, 56, 46, 16, 56, 156, 71, 62, 16, 44, 102, 48, 156, 76, 158, 4,
];

/** The pieces of its words and marks in the vocabulary of the language model of the voice, one for each, with the start and
 * the end. */
const PIECES = [
  101, 2339, 2515, 1996, 2693, 3524, 1029, 2009, 4627, 2006, 1996, 2034, 2773, 1997, 2049, 2360, 1010, 1998, 2025, 2077,
  1012, 102,
];

/** The tensor of the graph with the spectrum that the model asks for (`Engine::spectrum` of crates/aula-voice-tts):
 * the input of the split into its three parts. */
const SPECTRUM = "/Add_756_output_0";

const [file] = process.argv.slice(2);
if (file == null) throw new Error("usage: onnx-output.ts <file>");

/** A protobuf field with bytes. */
const field = (id: number, body: readonly number[]): number[] => [(id << 3) | 2, body.length, ...body];

/** The graph `onnx` with the output `SPECTRUM` too. A protobuf message that is appended to
 * another adds its values to it, so this appends a model that has only the output. */
function withSpectrum(onnx: Uint8Array): Uint8Array {
  const name = field(1, [...new TextEncoder().encode(SPECTRUM)]);
  // ModelProto.graph (7), GraphProto.output (12), ValueInfoProto.name (1).
  return Uint8Array.from(Buffer.concat([onnx, Uint8Array.from(field(7, field(12, name)))]));
}

const ids = [0, ...TOKENS, 0];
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
await writeFile(file, new Uint8Array(Float32Array.from(values).buffer));

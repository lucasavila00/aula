// Writes the output of ONNX Runtime that test/release.test.ts compares the engine with:
// `onnx-output/<release>.f32` (src/onnx-output.ts). Run it for each new release of the Spanish
// voice, commit the new file and delete the old one:
//
//   node packages/tts-tests/scripts/onnx-output.ts
//
// First set the size and the SHA-256 of `model.onnx` of the release below. ONNX Runtime needs about
// a minute to open the model: no test does it.
//
// The reference is ONNX Runtime's plain graph. Its optimized graph drifts from its own plain graph,
// so a comparison with it measures ONNX Runtime and not the engine.
import { mkdir } from "node:fs/promises";

import { getEngine } from "aula-engine";
import { pageEngine } from "aula-engine/test";
import { AULA_VOICE_RELEASE_ES, type ModelFile } from "aula-voice";
import { hostedFiles } from "aula-voice/program";
import * as ort from "onnxruntime-web";

import { ASSETS, sharedStorage, voiceBag } from "../../dev-scripts/assets.ts";
import { levels } from "../src/mel.ts";
import { writeOnnxOutput } from "../src/onnx-output.ts";
import { releaseFile } from "../src/release-files.ts";

/** The ONNX export of the release. aula does not use it, so its pin is here. */
const MODEL: ModelFile = {
  name: "model.onnx",
  bytes: 42_747_194,
  sha256: "8bba75d427d1bfaf7ebb301b8ff79bc7e6b8a6bdf232d7f118887fa770edcfb5",
};

/** The cue: with `¿` and `¡` (#1418). */
const CUE = "¿Por qué espera la jugada? ¡Empieza en la primera palabra de su frase, y no antes!";

/** The tensor of the graph with the spectrum that the model asks for: `TtsOutput.spectrum`. */
const SPECTRUM = "/out/Add_output_0";

/** A protobuf field with bytes. */
const field = (id: number, body: readonly number[]): number[] => [(id << 3) | 2, body.length, ...body];

/** The graph `onnx` with the output `SPECTRUM` too. A protobuf message that is appended to
 * another adds its values to it, so this appends a model that has only the output. */
function withSpectrum(onnx: Uint8Array): Uint8Array {
  const name = field(1, [...new TextEncoder().encode(SPECTRUM)]);
  // ModelProto.graph (7), GraphProto.output (12), ValueInfoProto.name (1).
  return Uint8Array.from([...onnx, ...field(7, field(12, name))]);
}

const engine = await pageEngine();
const [batch, ...more] = getEngine(engine).tts.tokenBatches(CUE, "es", []);
if (batch == null || more.length > 0) throw new Error("the cue is not one call of the model");
const ids = [0, ...batch.ids, 0];

const [model] = await hostedFiles(voiceBag(sharedStorage), ASSETS, [releaseFile(engine, MODEL, AULA_VOICE_RELEASE_ES)]);
if (model == null) throw new Error(`no bytes for ${MODEL.name} of ${AULA_VOICE_RELEASE_ES}`);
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
await mkdir(new URL("../onnx-output", import.meta.url), { recursive: true });
await writeOnnxOutput(AULA_VOICE_RELEASE_ES, {
  ids,
  durations: Array.from(durations, Number),
  levels: levels(spectrum),
  audio,
});

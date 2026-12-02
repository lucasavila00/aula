// The accuracy check on the model files: the narrator engine (the `tts` export of the aula
// component) against ONNX Runtime Web (one thread, in Node) on the same inputs. Prints, for each
// model call, whether the durations are equal, and the audio's largest error and signal-to-noise
// ratio. Exits with 1 when durations differ, or, with PARITY=1, when a byte differs.
//
//   node packages/tts-tests/scripts/compare.ts <model.onnx> <weights.avw> <cues.json>
//
// PARITY=1 uses the parity build and ONNX Runtime with graph optimizations disabled: the audio must
// be the same bytes. Else the optimized build against all graph optimizations.
//
// The model files come from aula-voice (`aula_voice.engine_weights`):
// - tiny-voca: <model.onnx> is the graph with the noise as an input (`--noise-input`), and
//   <cues.json> has `sentences` of `ids` and `stress`. Both runtimes get the same noise.
// - the student: <cues.json> has `input_ids` (and `student_durations`, if the graph takes
//   `given_durations`: then each cue also runs with them).
import { readFile } from "node:fs/promises";

import { loadEngine } from "@beff/aula/run";
import * as ort from "onnxruntime-web";

import { difference, sha256 } from "../src/fixtures.ts";
import { load, options } from "../src/narrator.ts";

const [onnxPath, weightsPath, cuesPath] = process.argv.slice(2);
if (onnxPath === undefined || weightsPath === undefined || cuesPath === undefined) {
  throw new Error("usage: compare.ts <model.onnx> <weights.avw> <cues.json>");
}
const parity = process.env["PARITY"] === "1";
ort.env.wasm.numThreads = 1;
await loadEngine();
const narrator = load(new Uint8Array(await readFile(weightsPath)));
narrator.setParity(parity);
const level = parity ? "disabled" : "all";
const session = await ort.InferenceSession.create(onnxPath, {
  executionProviders: ["wasm"],
  graphOptimizationLevel: level,
});
console.log(`${narrator.kind()} (${parity ? "parity" : "optimized"} build) against ONNX Runtime Web (${level})`);

/** A list of whole numbers from the cue file. */
function numbers(value: unknown, what: string): number[] {
  if (!Array.isArray(value) || !value.every((x) => typeof x === "number" && Number.isInteger(x))) {
    throw new Error(`the cue file: ${what} is not a list of whole numbers`);
  }
  return value.map(Number);
}
function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  const entries: [string, unknown][] = Object.entries(value);
  return entries.find(([k]) => k === key)?.[1];
}

const cues: unknown = JSON.parse(await readFile(cuesPath, "utf8"));
if (!Array.isArray(cues)) throw new Error("the cue file is not a list of cues");

const i64 = (xs: readonly number[]) => new ort.Tensor("int64", BigInt64Array.from(xs, BigInt), [1, xs.length]);
const f32 = (x: number) => new ort.Tensor("float32", Float32Array.of(x), [1]);

/** Standard normal noise from a fixed seed, the same for both runtimes. */
function gaussian(count: number, seed: number): Float32Array {
  const out = new Float32Array(count);
  let s = seed >>> 0 || 1;
  const next = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), (s + 1) / 4294967297);
  for (let i = 0; i < count; i += 2) {
    const r = Math.sqrt(-2 * Math.log(next()));
    const a = 2 * Math.PI * next();
    out[i] = r * Math.cos(a);
    if (i + 1 < count) out[i + 1] = r * Math.sin(a);
  }
  return out;
}

let calls = 0;
let equalDurations = 0;
let sameBytes = 0;
let worst = 0;
let lowest = Infinity;

async function compare(
  label: string,
  ours: { audio: Float32Array; durations: Uint32Array },
  feeds: Record<string, ort.Tensor>,
) {
  const out = await session.run(feeds);
  const audio = out["audio"]?.data;
  const durations = out["durations"]?.data;
  if (!(audio instanceof Float32Array) || !(durations instanceof BigInt64Array))
    throw new Error("the graph has no audio or durations");
  calls++;
  const equal =
    ours.durations.length === durations.length && ours.durations.every((d, i) => BigInt(d) === durations[i]);
  if (!equal) {
    console.log(`${label}: durations DIFFER\n  ours ${ours.durations.join(" ")}\n  onnx ${durations.join(" ")}`);
    return;
  }
  equalDurations++;
  const d = difference(ours.audio, audio);
  const same = sha256(ours.audio) === sha256(audio);
  if (same) sameBytes++;
  worst = Math.max(worst, d.maxAbs);
  lowest = Math.min(lowest, d.snr);
  console.log(
    `${label}: durations equal, ${same ? "the same bytes" : `max error ${d.maxAbs.toExponential(2)}, SNR ${d.snr.toFixed(1)} dB`}`,
  );
}

for (const [c, cue] of cues.entries()) {
  const sentences = field(cue, "sentences");
  if (Array.isArray(sentences)) {
    for (const [s, sentence] of sentences.entries()) {
      const ids = numbers(field(sentence, "ids"), "ids");
      const stress = numbers(field(sentence, "stress"), "stress");
      const frames = narrator.durations(Uint32Array.from(ids), options({ stress })).reduce((a, b) => a + b, 0);
      const noise = gaussian(frames * narrator.hop(), 1000 * c + s);
      const ours = narrator.speak(Uint32Array.from(ids), options({ stress, noise }));
      await compare(`cue ${String(c)} call ${String(s)} (${String(ids.length)} tokens)`, ours, {
        tokens: i64(ids),
        stress: i64(stress),
        voice: new ort.Tensor("int64", BigInt64Array.of(1n), [1]),
        speed: f32(1),
        pitch_shift: f32(0),
        pitch_range: f32(1),
        noise: new ort.Tensor("float32", noise, [1, noise.length]),
      });
    }
  } else {
    const ids = numbers(field(cue, "input_ids"), "input_ids");
    const givenInput = session.inputNames.includes("given_durations");
    for (const given of givenInput ? [false, true] : [false]) {
      const durations = given ? numbers(field(cue, "student_durations"), "student_durations") : undefined;
      const ours = narrator.speak(Uint32Array.from(ids), options({ durations }));
      const feeds: Record<string, ort.Tensor> = {
        input_ids: i64(ids),
        voice: new ort.Tensor("int64", BigInt64Array.of(0n), [1]),
        speed: f32(1),
      };
      if (givenInput) feeds["given_durations"] = i64(durations ?? Array.from(ours.durations));
      await compare(`cue ${String(c)}${given ? " (given durations)" : ""} (${String(ids.length)} tokens)`, ours, feeds);
    }
  }
}
console.log(
  `${String(equalDurations)}/${String(calls)} calls with equal durations, ${String(sameBytes)} with the same bytes; ` +
    `largest error ${worst.toExponential(2)}; lowest SNR ${lowest.toFixed(1)} dB`,
);
process.exitCode = equalDurations === calls && (!parity || sameBytes === calls) ? 0 : 1;

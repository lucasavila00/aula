// The speed check on the model files: the narrator engine (the `tts` export of the aula component,
// optimized build) against ONNX Runtime Web (all graph optimizations), each on one WebAssembly
// thread in Node, on the same calls. For each cue: the best of 3 runs of all its calls, after one
// warm-up run. Prints the load time of the weight file (the best of 5), x real time and the
// geometric mean over the cues of ONNX Runtime's time divided by the engine's time.
//
//   node packages/tts-tests/scripts/bench.ts <model.onnx> <weights.avw> <cues.json>
//
// The engine gets the cue's `student_durations`; the release's graph predicts its own (the same).
import { readFile } from "node:fs/promises";

import { videoRun } from "@beff/aula";
import { memoryStorage } from "aula-engine";
import { packagedFiles, requireTex } from "aula-engine/node";
import * as ort from "onnxruntime-web";

import { load, options, type Call } from "../src/narrator.ts";

const [onnxPath, weightsPath, cuesPath] = process.argv.slice(2);
if (onnxPath == null || weightsPath == null || cuesPath == null) {
  throw new Error("usage: bench.ts <model.onnx> <weights.avw> <cues.json>");
}
ort.env.wasm.numThreads = 1;
const bag = {
  assets: {
    ...packagedFiles((url) => readFile(url)),
    hosted: () => Promise.resolve({ _tag: "Left" as const, left: "no hosted file" }),
  },
  runStorage: memoryStorage(),
  tex: { sync: requireTex },
};
await using _run = await videoRun(bag);
const weights = new Uint8Array(await readFile(weightsPath));
let loadMs = Infinity;
for (let r = 0; r < 5; r++) {
  const start = performance.now();
  load(bag, weights);
  loadMs = Math.min(loadMs, performance.now() - start);
}
const narrator = load(bag, weights);
narrator.setParity(false);
const session = await ort.InferenceSession.create(onnxPath, {
  executionProviders: ["wasm"],
  graphOptimizationLevel: "all",
});

/** A list of whole numbers from the cue file. */
function numbers(value: unknown, what: string): number[] {
  if (!Array.isArray(value) || !value.every((x) => typeof x === "number" && Number.isInteger(x))) {
    throw new Error(`the cue file: ${what} is not a list of whole numbers`);
  }
  return value.map(Number);
}
function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value == null) return undefined;
  const entries: [string, unknown][] = Object.entries(value);
  return entries.find(([k]) => k === key)?.[1];
}
const i64 = (xs: readonly number[]) => new ort.Tensor("int64", BigInt64Array.from(xs, BigInt), [1, xs.length]);
const one = (x: number) => new ort.Tensor("float32", Float32Array.of(x), [1]);
const voice = (v: number) => new ort.Tensor("int64", BigInt64Array.of(BigInt(v)), [1]);

interface ModelCall {
  ids: number[];
  engine: Call;
  ort: Record<string, ort.Tensor>;
}
const cues: unknown = JSON.parse(await readFile(cuesPath, "utf8"));
if (!Array.isArray(cues)) throw new Error("the cue file is not a list of cues");
const lists: ModelCall[][] = cues.map((cue: unknown) => {
  const ids = numbers(field(cue, "input_ids"), "input_ids");
  const durations = numbers(field(cue, "student_durations"), "student_durations");
  return [
    {
      ids,
      engine: { voice: 0, durations },
      ort: { input_ids: i64(ids), voice: voice(0), speed: one(1) },
    },
  ];
});

/** The best of 3 runs of `run` over `list`, in ms, and the seconds of audio. */
async function time(
  call: (c: ModelCall) => Promise<number>,
  list: readonly ModelCall[],
): Promise<{ ms: number; seconds: number }> {
  let best = Infinity;
  let samples = 0;
  for (let r = 0; r < 3; r++) {
    const start = performance.now();
    samples = 0;
    for (const c of list) samples += await call(c);
    best = Math.min(best, performance.now() - start);
  }
  return { ms: best, seconds: samples / 24000 };
}

const runModel = (c: ModelCall): Promise<number> =>
  Promise.resolve(narrator.speak(Uint32Array.from(c.ids), options(c.engine)).audio.length);
const runOrt = async (c: ModelCall): Promise<number> => (await session.run(c.ort))["audio"]?.dims.at(-1) ?? 0;

const engineTimes: { ms: number; seconds: number }[] = [];
const ortTimes: { ms: number; seconds: number }[] = [];
for (const list of lists) {
  await time(runModel, list);
  engineTimes.push(await time(runModel, list));
  await time(runOrt, list);
  ortTimes.push(await time(runOrt, list));
}
const geo = (xs: readonly number[]) => Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length);
const rtf = (rows: readonly { ms: number; seconds: number }[]) => geo(rows.map((r) => r.seconds / (r.ms / 1000)));
const ratio = geo(engineTimes.map((e, i) => (ortTimes[i]?.ms ?? Number.NaN) / e.ms));
console.log(
  `aula-voice, ${String(lists.length)} cues: load ${loadMs.toFixed(0)} ms, engine ${rtf(engineTimes).toFixed(1)}x real time, ` +
    `ONNX Runtime Web ${rtf(ortTimes).toFixed(1)}x; the engine is ${ratio.toFixed(2)}x as fast (geometric mean)`,
);

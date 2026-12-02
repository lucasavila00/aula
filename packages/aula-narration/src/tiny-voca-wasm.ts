// The model call of tiny-voca: its ONNX export on ONNX Runtime Web's WebAssembly backend. The
// browser's worker (aula-app's tiny-voca-worker.ts) and the CLI (`createTinyVoca` of node.ts) use
// it, so both give the same token lengths and word times. The test of the same word times
// (`packages/dev-scripts/same-times.test.ts`) checks it.

import * as ort from "onnxruntime-web/wasm";

import type { TinyVocaInfer } from "./tiny-voca.ts";

/** A row of int64 values, as the model takes its tokens and stress. */
const ints = (values: readonly number[]): ort.Tensor =>
  new ort.Tensor(
    "int64",
    BigInt64Array.from(values, (v) => BigInt(v)),
    [1, values.length],
  );

/** One float32 value. */
const float = (value: number): ort.Tensor => new ort.Tensor("float32", new Float32Array([value]), [1]);

/** The model call of the ONNX file `model` on WebAssembly, with `threads` threads. `wasm` is
 * ONNX Runtime's WebAssembly file (`ort-wasm-simd-threaded.wasm`) when the caller has its bytes;
 * without it, ONNX Runtime reads the file next to its own module. */
export async function wasmInfer(model: Uint8Array, threads: number, wasm?: ArrayBuffer): Promise<TinyVocaInfer> {
  ort.env.wasm.numThreads = threads;
  if (wasm !== undefined) ort.env.wasm.wasmBinary = wasm;
  const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
  return async (ids, stress, voice, speed) => {
    const outputs = await session.run({
      tokens: ints(ids),
      stress: ints(stress),
      voice: new ort.Tensor("int64", BigInt64Array.from([BigInt(voice)]), [1]),
      speed: float(speed),
      pitch_shift: float(0),
      pitch_range: float(1),
    });
    const audio = outputs["audio"]?.data;
    const durations = outputs["durations"]?.data;
    if (!(audio instanceof Float32Array)) throw new Error("tiny-voca gave no float32 audio");
    if (!(durations instanceof BigInt64Array)) throw new Error("tiny-voca gave no durations");
    return { audio, durations: Array.from(durations, Number) };
  };
}

// tiny-voca for the CLI: @beff/aula-narration's pipeline around one model call on ONNX Runtime's
// CPU provider (onnxruntime-node), with dizione as its text front end. It has its own `time` and
// `speak`, as every narrator has. The commands use Kokoro (src/kokoro.ts). The browser runs the same
// ONNX file on ONNX Runtime Web (WebAssembly); both give the same token lengths, so the same
// word times (`packages/dev-scripts/same-times.test.ts`).
// The first use downloads the pinned model and dizione's source file (tiny-voca's GGUF file) into
// the models folder, and checks their SHA-256.
// The model loads on the first text; its imports (onnxruntime-node, dizione) load only then.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import {
  type Narrator,
  TINY_VOCA_FILES,
  TINY_VOCA_REVISION,
  type TinyVocaInfer,
  type TinyVocaVoice,
  tinyVocaNarrator,
  tinyVocaUrl,
} from "@beff/aula-narration";

import type { FsCapability, LogCapability } from "./capabilities.ts";
import { download, type Fetch } from "./models.ts";

/** The model on ONNX Runtime's CPU provider, with one thread: tiny-voca is small. */
async function cpuInfer(model: Uint8Array): Promise<TinyVocaInfer> {
  const ort = await import("onnxruntime-node");
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ["cpu"],
    intraOpNumThreads: 1,
    interOpNumThreads: 1,
  });
  const ints = (values: readonly number[]): InstanceType<typeof ort.Tensor> =>
    new ort.Tensor(
      "int64",
      BigInt64Array.from(values, (v) => BigInt(v)),
      [1, values.length],
    );
  const float = (value: number): InstanceType<typeof ort.Tensor> =>
    new ort.Tensor("float32", new Float32Array([value]), [1]);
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

/** tiny-voca with `voice` on the CPU, with its model files in `models/`. */
export function createTinyVoca(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
  voice: TinyVocaVoice,
): Narrator {
  const folder = path.join(models, "tiny-voca", TINY_VOCA_REVISION);
  const read = (file: (typeof TINY_VOCA_FILES)[keyof typeof TINY_VOCA_FILES]): Promise<Uint8Array> =>
    download(capabilities, fetch, {
      destination: path.join(folder, file.path),
      url: tinyVocaUrl(file),
      hash: file.sha256,
      model: "tiny-voca",
    });
  return tinyVocaNarrator(voice, "cpu", async () => {
    const { phonemizerOf } = await import("dizione");
    // dizione's tables: tiny-voca's GGUF file of the same revision, which dizione reads as it is.
    const { SOURCE } = await import("dizione/tables");
    const [model, gguf] = await Promise.all([
      read(TINY_VOCA_FILES.model),
      download(capabilities, fetch, {
        destination: path.join(folder, "gguf", "tiny-voca-js.gguf"),
        url: SOURCE.url,
        hash: SOURCE.sha256,
        model: "tiny-voca",
      }),
    ]);
    const bytes = gguf.buffer.slice(gguf.byteOffset, gguf.byteOffset + gguf.byteLength);
    if (!(bytes instanceof ArrayBuffer)) throw new Error("the tiny-voca phonemizer file is not an ArrayBuffer");
    return { infer: await cpuInfer(model), phonemize: await phonemizerOf(bytes) };
  });
}

// The narrator worker (webgpu.ts starts it), an entry file: Kokoro v1.0 (ONNX, full precision)
// with the `bf_emma` voice on WebGPU, through Transformers.js. Like kokoro-js, it calls the
// model directly, here the export that also returns each token's duration, so
// @beff/aula-narration times every phoneme and word. Without
// WebGPU it fails with the reason.
//
// It starts when the page makes the narrator (choice.ts): when the page opens, or at the choice.
// It posts each step (@beff/aula-narration's steps.ts) as a status: the download (the bytes
// that Transformers.js reports), the start (the model on the GPU, then eSpeak NG), then "" when
// it is ready.

import { StyleTextToSpeech2Model, Tensor } from "@huggingface/transformers";
import { phonemize as espeak } from "phonemizer";

import {
  britishPhonemizer,
  downloadStep,
  FILES,
  fileUrl,
  MODEL,
  REVISION,
  speak,
  startStep,
  type Infer,
  type Phonemize,
  type Voice,
  voiceOf,
} from "@beff/aula-narration";

import { Parsers } from "../parsers.ts";
import { hasWebGPU } from "./gpu.ts";
import { errorMessage, type SpeakRequest, type WorkerMessage } from "./protocol.ts";

const post = (message: WorkerMessage): void => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(message);
};

// The one handler of the worker: a rejection that no code handles goes to the page, which stops
// with it. An error that the worker throws reaches the page as the worker's `error` event.
self.addEventListener("unhandledrejection", (event) => {
  post(errorMessage(event.reason));
});

const bytes = async (url: string): Promise<Response> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return response;
};

/** The step that the status names now. */
let shown = "";
/** Posts step `text` when it is new ("" when there is none). */
const status = (text: string): void => {
  if (text === shown) return;
  shown = text;
  post({ kind: "status", text });
};

/** The data of output `name` of a model call. */
function output(outputs: unknown, name: string): unknown {
  const tensor: unknown = typeof outputs === "object" && outputs !== null ? Reflect.get(outputs, name) : undefined;
  return tensor instanceof Tensor ? tensor.data : undefined;
}

/** The first part of the start. The first start takes longer: the browser prepares the model
 * for the GPU. */
const STARTING = startStep(1, 2, "the model on the GPU");

async function load(): Promise<{ voice: Voice; infer: Infer; phonemize: Phonemize }> {
  if (!(await hasWebGPU(navigator)))
    throw new Error("this browser has no WebGPU: narration needs it. Use Chrome or Edge.");
  let done = false;
  const [model, tokenizer, voiceFile] = await Promise.all([
    StyleTextToSpeech2Model.from_pretrained(MODEL, {
      revision: REVISION,
      dtype: "fp32",
      device: "webgpu",
      progress_callback: (info) => {
        if (info.status !== "progress_total" || done) return;
        // After the download, the model starts on the GPU: a step with no progress.
        done = info.progress >= 100;
        status(done ? STARTING : downloadStep(info.loaded, info.total));
      },
    }),
    bytes(fileUrl(FILES.tokenizer)).then(async (r) => Parsers.KokoroTokenizer.parse(await r.json())),
    bytes(fileUrl(FILES.voice)).then(async (r) => new Uint8Array(await r.arrayBuffer())),
  ]);
  const infer: Infer = async (ids, style, speed) => {
    const outputs: unknown = await model({
      input_ids: new Tensor(
        "int64",
        BigInt64Array.from(ids, (id) => BigInt(id)),
        [1, ids.length],
      ),
      style: new Tensor("float32", style, [1, style.length]),
      speed: new Tensor("float32", new Float32Array([speed]), [1]),
    });
    const waveform = output(outputs, "waveform");
    const durations = output(outputs, "durations");
    if (!(waveform instanceof Float32Array)) throw new Error("Kokoro gave no float32 waveform");
    if (!(durations instanceof BigInt64Array || durations instanceof Int32Array || durations instanceof Float32Array)) {
      throw new Error("Kokoro gave no durations");
    }
    return { audio: new Float32Array(waveform), durations: Array.from(durations, Number) };
  };
  const voice = voiceOf(tokenizer, voiceFile);
  // eSpeak NG starts on its first call: here, so that the first speech does not wait for it.
  status(startStep(2, 2, "the phonemizer"));
  await espeak("a", "en-gb");
  status("");
  return { voice, infer, phonemize: britishPhonemizer(espeak, new Set(voice.vocab.keys())) };
}

const ready = load();
// One request at a time: the GPU runs one model call at a time anyway.
let queue: Promise<void> = Promise.resolve();

self.addEventListener("message", (event: MessageEvent<SpeakRequest>) => {
  const { id, text, speed } = event.data;
  queue = queue.then(async () => {
    const { voice, infer, phonemize } = await ready;
    const speech = await speak(voice, infer, phonemize, text, speed);
    self.postMessage({ kind: "speech", id, ...speech } satisfies WorkerMessage, {
      transfer: [speech.samples.buffer],
    });
  });
});

// The tiny-voca narrator worker (services.ts starts it), an entry file: tiny-voca's ONNX export
// on ONNX Runtime Web's WebAssembly backend (tiny-voca-wasm.ts), with dizione as its text front end, and the
// pipeline of @beff/aula-narration. The worker's name is the voice (F2 or M2). It needs no
// WebGPU.
//
// It starts when the page asks for the first speech. It downloads the pinned model from Hugging
// Face (21 MB) and dizione's phonemizer tables from the site (2.5 MB), and at the same time ONNX
// Runtime's WebAssembly file from the site (15 MB, about 4 MB with gzip). It posts each step
// (@beff/aula-narration's steps.ts) as a status: the bytes of the
// download, then each part of the start.

import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import tables from "dizione/phonemizer.gguf?url";

import type { DownloadProgress, TinyVocaParts, TinyVocaVoice } from "@beff/aula-narration";
import { PHONEMIZER_BYTES, phonemizerOf } from "dizione";

import { ORT_WASM_BYTES } from "./ort-wasm.ts";
import { errorMessage, type SpeakRequest, type WorkerMessage } from "./protocol.ts";
import { wasmInfer } from "./tiny-voca-wasm.ts";

// @beff/aula-narration loads the engine's WebAssembly with a top-level await. A static import
// would hold this module until it is ready, and the worker would lose the messages that come
// before its listener: the first speech request. So the listener comes first, and the pipeline
// loads after it.
const narration = import("@beff/aula-narration");

const post = (message: WorkerMessage): void => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(message);
};

// The one handler of the worker: a rejection that no code handles goes to the page, which stops
// with it. An error that the worker throws reaches the page as the worker's `error` event.
self.addEventListener("unhandledrejection", (event) => {
  post(errorMessage(event.reason));
});

const status = (text: string): void => {
  post({ kind: "status", text });
};

/** The bytes at `url` (`size` bytes), with their progress in `progress`. The URLs are pinned (a
 * Hugging Face revision, a bundled asset) and come over HTTPS, so the page checks no hash. */
async function download(url: string, size: number, progress: DownloadProgress): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return progress.read(response, size);
}

/** The voice of this worker: its name. */
async function voiceOf(name: string): Promise<TinyVocaVoice> {
  const { TINY_VOCA_VOICES } = await narration;
  const voice = TINY_VOCA_VOICES.find((v) => v === name);
  if (!voice) throw new Error(`no tiny-voca voice ${JSON.stringify(name)}: use ${TINY_VOCA_VOICES.join(" or ")}`);
  return voice;
}

async function load(): Promise<TinyVocaParts> {
  const { downloadProgress, startStep, TINY_VOCA_FILES, tinyVocaUrl } = await narration;
  const { model: file } = TINY_VOCA_FILES;
  // The sizes are pinned, so the first step already has the full total.
  const progress = downloadProgress(status, file.bytes + PHONEMIZER_BYTES + ORT_WASM_BYTES);
  // ONNX Runtime's WebAssembly file downloads at the same time as the model and the tables, and
  // the session takes its bytes: it does not download it again after them.
  const [model, phonemizer, binary] = await Promise.all([
    download(tinyVocaUrl(file), file.bytes, progress),
    download(tables, PHONEMIZER_BYTES, progress),
    download(wasm, ORT_WASM_BYTES, progress),
  ]);
  // ONNX Runtime compiles its WebAssembly module with the first session.
  status(startStep(1, 2, "ONNX Runtime and the model"));
  ort.env.wasm.wasmBinary = binary;
  // More threads need a cross-origin isolated page (SharedArrayBuffer).
  const infer = await wasmInfer(new Uint8Array(model), self.crossOriginIsolated ? 4 : 1);
  const phonemize = await phonemizerOf(phonemizer);
  status("");
  return { infer, phonemize };
}

const voice = voiceOf(self.name);
const ready = load();
// One request at a time.
let queue: Promise<void> = Promise.resolve();

self.addEventListener("message", (event: MessageEvent<SpeakRequest>) => {
  const { id, text, speed } = event.data;
  queue = queue.then(async () => {
    const { speakTinyVoca } = await narration;
    const speech = await speakTinyVoca(await ready, await voice, text, speed);
    self.postMessage({ kind: "speech", id, ...speech } satisfies WorkerMessage, {
      transfer: [speech.samples.buffer],
    });
  });
});

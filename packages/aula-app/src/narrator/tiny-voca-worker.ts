// The tiny-voca narrator worker (services.ts starts it), an entry file: tiny-voca's ONNX export
// on ONNX Runtime Web's WebAssembly backend (tiny-voca-wasm.ts), with dizione as its text front end, and the
// pipeline of @beff/aula-narration. The worker's name is the voice (F2 or M2). It needs no
// WebGPU.
//
// It starts when the page asks for the first speech. It downloads the pinned model from Hugging
// Face (21 MB) and dizione's phonemizer tables from the site (2.5 MB), checks their SHA-256, and
// at the same time ONNX Runtime's WebAssembly file from the site (15 MB, about 4 MB with gzip).
// It posts each step (@beff/aula-narration's steps.ts) as a status: the bytes of the
// download, then each part of the start.

import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import tables from "dizione/phonemizer.gguf?url";

import type { DownloadProgress, TinyVocaParts, TinyVocaVoice } from "@beff/aula-narration";
import { PHONEMIZER_BYTES, PHONEMIZER_SHA256, phonemizerOf } from "dizione";

import { ORT_WASM_BYTES } from "./ort-wasm.ts";
import type { SpeakRequest, WorkerMessage } from "./protocol.ts";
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

const status = (text: string): void => {
  post({ kind: "status", text });
};

const hex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The bytes at `url` (`size` bytes), with their progress in `progress`, checked against
 * `sha256`. */
async function download(url: string, size: number, sha256: string, progress: DownloadProgress): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  const bytes = await progress.read(response, size);
  const got = hex(await crypto.subtle.digest("SHA-256", bytes));
  if (got !== sha256) throw new Error(`${url}: SHA-256 ${got}, expected ${sha256}`);
  return bytes;
}

/** The bytes of ONNX Runtime's WebAssembly file, from the site, with their progress in
 * `progress`. */
async function runtime(progress: DownloadProgress): Promise<ArrayBuffer> {
  const response = await fetch(wasm);
  if (!response.ok) throw new Error(`${wasm}: HTTP ${String(response.status)}`);
  return progress.read(response, ORT_WASM_BYTES);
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
  const progress = downloadProgress(status);
  const { model: file } = TINY_VOCA_FILES;
  // ONNX Runtime's WebAssembly file downloads at the same time as the model and the tables, and
  // the session takes its bytes: it does not download it again after them.
  const [model, phonemizer, binary] = await Promise.all([
    download(tinyVocaUrl(file), file.bytes, file.sha256, progress),
    download(tables, PHONEMIZER_BYTES, PHONEMIZER_SHA256, progress),
    runtime(progress),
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
    try {
      const { speakTinyVoca } = await narration;
      const speech = await speakTinyVoca(await ready, await voice, text, speed);
      self.postMessage({ kind: "speech", id, ...speech } satisfies WorkerMessage, {
        transfer: [speech.samples.buffer],
      });
    } catch (error) {
      status("");
      post({ kind: "failed", id, error: error instanceof Error ? error.message : String(error) });
    }
  });
});

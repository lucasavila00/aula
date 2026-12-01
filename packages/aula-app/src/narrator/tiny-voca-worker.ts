// The tiny-voca narrator worker (services.ts starts it), an entry file: tiny-voca's ONNX export
// on ONNX Runtime Web's WebAssembly backend (tiny-voca-wasm.ts), with dizione as its text front end, and the
// pipeline of @beff/aula-narration. The worker's name is the voice (F2 or M2). It needs no
// WebGPU.
//
// It starts when the page asks for the first speech. It downloads the two pinned files from
// Hugging Face (29 MB), checks their SHA-256, and posts each step as a status.

import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

import {
  type ModelFile,
  speakTinyVoca,
  TINY_VOCA_FILES,
  TINY_VOCA_VOICES,
  type TinyVocaParts,
  type TinyVocaVoice,
  tinyVocaUrl,
} from "@beff/aula-narration";
import { phonemizerOf } from "dizione";

import type { SpeakRequest, WorkerMessage } from "./protocol.ts";
import { wasmInfer } from "./tiny-voca-wasm.ts";

const post = (message: WorkerMessage): void => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(message);
};

const status = (text: string): void => {
  post({ kind: "status", text });
};

const hex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The bytes of `file`, checked against its pinned SHA-256. */
async function download(file: ModelFile): Promise<ArrayBuffer> {
  const url = tinyVocaUrl(file);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  const bytes = await response.arrayBuffer();
  const sha256 = hex(await crypto.subtle.digest("SHA-256", bytes));
  if (sha256 !== file.sha256) throw new Error(`${url}: SHA-256 ${sha256}, expected ${file.sha256}`);
  return bytes;
}

/** The voice of this worker: its name. */
function voiceOf(name: string): TinyVocaVoice {
  const voice = TINY_VOCA_VOICES.find((v) => v === name);
  if (!voice) throw new Error(`no tiny-voca voice ${JSON.stringify(name)}: use ${TINY_VOCA_VOICES.join(" or ")}`);
  return voice;
}

async function load(): Promise<TinyVocaParts> {
  status("Loading the narrator…");
  const [model, phonemizer] = await Promise.all([
    download(TINY_VOCA_FILES.model),
    download(TINY_VOCA_FILES.phonemizer),
  ]);
  status("Starting the narrator…");
  ort.env.wasm.wasmPaths = { wasm };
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
      const speech = await speakTinyVoca(await ready, voice, text, speed);
      self.postMessage({ kind: "speech", id, ...speech } satisfies WorkerMessage, {
        transfer: [speech.samples.buffer],
      });
    } catch (error) {
      status("");
      post({ kind: "failed", id, error: error instanceof Error ? error.message : String(error) });
    }
  });
});

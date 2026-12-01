// The narrator worker (webgpu.ts starts it), an entry file: Kokoro v1.0 (ONNX, full precision)
// with the `bf_emma` voice on WebGPU, through Transformers.js. Like kokoro-js, it calls the
// model directly, here the export that also returns each token's duration, so
// @beff/aula-narration times every phoneme and word. Without
// WebGPU it fails with the reason.
//
// It starts when the page asks for the first speech, and posts each step as a status: the
// download ("Loading the narrator (N%)…"), the start ("Starting the narrator…": the WebAssembly
// runtime, the model on the GPU and eSpeak NG), then "" when it is ready. A step that waits
// longer than `SLOW` says so, and so does a speech that takes that long.

import { StyleTextToSpeech2Model, Tensor } from "@huggingface/transformers";
import { phonemize as espeak } from "phonemizer";

import {
  britishPhonemizer,
  FILES,
  fileUrl,
  MODEL,
  REVISION,
  speak,
  type Infer,
  type Phonemize,
  type Voice,
  voiceOf,
} from "@beff/aula-narration";

import { Parsers } from "../parsers.ts";
import type { SpeakRequest, WorkerMessage } from "./protocol.ts";

/** Milliseconds after which a step says that it takes longer than usual. */
const SLOW = 30_000;

const post = (message: WorkerMessage): void => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(message);
};

const bytes = async (url: string): Promise<Response> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return response;
};

/** The step that the status names now, and its timer that says when it is slow. */
let timer: ReturnType<typeof setTimeout> | undefined;
/** Posts status `text`, and `slow` if the step still runs after `SLOW`; "" ends the step. */
const status = (text: string, slow = ""): void => {
  clearTimeout(timer);
  post({ kind: "status", text });
  if (slow !== "") {
    timer = setTimeout(() => {
      post({ kind: "status", text: slow });
    }, SLOW);
  }
};

/** True when the browser gives a WebGPU adapter. */
async function webgpu(): Promise<boolean> {
  const gpu: unknown = Reflect.get(navigator, "gpu");
  const request: unknown = typeof gpu === "object" && gpu !== null ? Reflect.get(gpu, "requestAdapter") : undefined;
  if (typeof request !== "function") return false;
  const adapter: unknown = await Reflect.apply(request, gpu, []);
  return typeof adapter === "object" && adapter !== null;
}

/** The data of output `name` of a model call. */
function output(outputs: unknown, name: string): unknown {
  const tensor: unknown = typeof outputs === "object" && outputs !== null ? Reflect.get(outputs, name) : undefined;
  return tensor instanceof Tensor ? tensor.data : undefined;
}

const STARTING = "Starting the narrator…";
const STARTING_SLOW =
  "Starting the narrator… The first start takes longer: the browser prepares the model for the GPU.";

async function load(): Promise<{ voice: Voice; infer: Infer; phonemize: Phonemize }> {
  status("Loading the narrator…");
  if (!(await webgpu())) throw new Error("this browser has no WebGPU: narration needs it. Use Chrome or Edge.");
  let shown = -1;
  const [model, tokenizer, voiceFile] = await Promise.all([
    StyleTextToSpeech2Model.from_pretrained(MODEL, {
      revision: REVISION,
      dtype: "fp32",
      device: "webgpu",
      progress_callback: (info) => {
        if (info.status !== "progress_total") return;
        const percent = Math.floor(info.progress);
        if (percent === shown) return;
        shown = percent;
        // After the download, the model starts on the GPU: a step with no progress.
        if (percent >= 100) status(STARTING, STARTING_SLOW);
        else status(`Loading the narrator (${String(percent)}%)…`);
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
  if (shown < 100) status(STARTING, STARTING_SLOW);
  const voice = voiceOf(tokenizer, voiceFile);
  // eSpeak NG starts on its first call: here, so that the first speech does not wait for it.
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
    try {
      const { voice, infer, phonemize } = await ready;
      status("", "Narrating takes longer than usual…");
      const speech = await speak(voice, infer, phonemize, text, speed);
      status("");
      self.postMessage({ kind: "speech", id, ...speech } satisfies WorkerMessage, {
        transfer: [speech.samples.buffer],
      });
    } catch (error) {
      status("");
      post({ kind: "failed", id, error: error instanceof Error ? error.message : String(error) });
    }
  });
});

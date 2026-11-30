// The narrator worker (webgpu.ts starts it), an entry file: Kokoro v1.0 (ONNX, full precision)
// with the `bf_emma` voice on WebGPU, through Transformers.js. Like kokoro-js, it calls the
// model directly, here the export that also returns each token's duration, so kokoro.ts can
// time every phoneme and align.ts every word. Without WebGPU it fails with the reason.

import { StyleTextToSpeech2Model, Tensor } from "@huggingface/transformers";
import { phonemize as espeak } from "phonemizer";

import { Parsers } from "../parsers.ts";
import { speak, type Infer, type Voice } from "./kokoro.ts";
import { britishPhonemizer } from "./phonemize.ts";
import type { SpeakRequest, WorkerMessage } from "./protocol.ts";

/** Kokoro v1.0 with a duration output, pinned. */
const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";
const REVISION = "dd4401a9add81ac692d20e240d22ec9dda82cc29";
const FILES = `https://huggingface.co/${MODEL}/resolve/${REVISION}`;

const post = (message: WorkerMessage): void => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(message);
};

const bytes = async (url: string): Promise<Response> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return response;
};

/** The data of output `name` of a model call. */
function output(outputs: unknown, name: string): unknown {
  const tensor: unknown = typeof outputs === "object" && outputs !== null ? Reflect.get(outputs, name) : undefined;
  return tensor instanceof Tensor ? tensor.data : undefined;
}

async function load(): Promise<{ voice: Voice; infer: Infer }> {
  if (!("gpu" in navigator)) throw new Error("this browser has no WebGPU: narration needs it");
  let shown = -1;
  const [model, tokenizer, styles] = await Promise.all([
    StyleTextToSpeech2Model.from_pretrained(MODEL, {
      revision: REVISION,
      dtype: "fp32",
      device: "webgpu",
      progress_callback: (info) => {
        if (info.status !== "progress_total") return;
        const percent = Math.floor(info.progress);
        if (percent === shown) return;
        shown = percent;
        post({ kind: "loading", text: `Loading the narrator (${String(percent)}%)…` });
      },
    }),
    bytes(`${FILES}/tokenizer.json`).then(async (r) => Parsers.KokoroTokenizer.parse(await r.json())),
    bytes(`${FILES}/voices/bf_emma.bin`).then(async (r) => new Float32Array(await r.arrayBuffer())),
  ]);
  const vocab = new Map(Object.entries(tokenizer.model.vocab));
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
  return { voice: { vocab, styles }, infer };
}

const ready = load();
const phonemize = ready.then(({ voice }) => britishPhonemizer(espeak, new Set(voice.vocab.keys())));
// One request at a time: the GPU runs one model call at a time anyway.
let queue: Promise<void> = Promise.resolve();

self.addEventListener("message", (event: MessageEvent<SpeakRequest>) => {
  const { id, text, speed } = event.data;
  queue = queue.then(async () => {
    try {
      const { voice, infer } = await ready;
      const speech = await speak(voice, infer, await phonemize, text, speed);
      self.postMessage({ kind: "speech", id, ...speech } satisfies WorkerMessage, {
        transfer: [speech.samples.buffer],
      });
    } catch (error) {
      post({ kind: "failed", id, error: error instanceof Error ? error.message : String(error) });
    }
  });
});

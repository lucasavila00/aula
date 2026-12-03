// The aula-voice narrator worker (the page starts it: start.ts), an entry file: aula-voice's weight
// file on aula's engine (aula-tts, `@beff/aula-narration/tts`, as in the CLI), with misaki (in the
// engine) as its text front end, and the pipeline of @beff/aula-narration. It needs no WebGPU.
//
// It starts when the page makes the narrator (made.ts): when the page opens.
// It downloads the weight file: from the site in the Pages build, and from the server in the build
// of `aula web`, which serves the file of the CLI's model cache (vite.ts). It posts each step (@beff/aula-narration's steps.ts) as a status: the bytes of
// the download, then the start.

import weights from "virtual:aula-voice.avw?url";

import {
  AULA_VOICE_WEIGHTS,
  type AulaVoiceParts,
  britishPhonemizer,
  downloadProgress,
  KOKORO_VOCAB,
  speakAulaVoice,
  startStep,
} from "@beff/aula-narration";
import { aulaVoiceModel } from "@beff/aula-narration/tts";

import { narratorEndpoint } from "./protocol.ts";

// The port to the build worker, from the page: the requests come on it, and the answers, the
// steps and an error that no code handles go on it.
const endpoint = narratorEndpoint(self);
const post = endpoint.post;

const status = (text: string): void => {
  post({ kind: "status", text });
};

/** The weight file, with its progress. It comes from the site (the build checked its SHA-256) or
 * from the server of `aula web` (the CLI checked it), so the page checks no hash. The size is
 * pinned, so the first step has the full total, and it shows before the answer: on first use,
 * the server of `aula web` downloads and makes the file before it answers. */
async function download(): Promise<ArrayBuffer> {
  const progress = downloadProgress(status, AULA_VOICE_WEIGHTS.bytes);
  const response = await fetch(weights);
  if (!response.ok) throw new Error(`${weights}: HTTP ${String(response.status)}`);
  return progress.read(response, AULA_VOICE_WEIGHTS.bytes);
}

async function load(): Promise<AulaVoiceParts> {
  const avw = await download();
  status(startStep(1, 1, "the engine and the model"));
  const model = await aulaVoiceModel(new Uint8Array(avw));
  status("");
  return { model, phonemize: britishPhonemizer(new Set(KOKORO_VOCAB.keys())) };
}

const ready = load();
// One request at a time.
let queue: Promise<void> = Promise.resolve();

endpoint.requests(({ id, text, speed }) => {
  queue = queue.then(async () => {
    const speech = await speakAulaVoice(await ready, text, speed);
    post({ kind: "speech", id, ...speech }, [speech.samples.buffer]);
  });
});

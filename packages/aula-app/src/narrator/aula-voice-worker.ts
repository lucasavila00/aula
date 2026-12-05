// The aula-voice narrator worker (the page starts it when it opens: start.ts), an entry file:
// aula-voice's weight file on aula's engine (aula-tts, `@beff/aula-narration/tts`, as in the CLI),
// with misaki (in the engine) as its text front end, and the pipeline of @beff/aula-narration. It
// needs no WebGPU.
//
// It does not download the weight file: the page does, from the first byte of its HTML (the inline
// script that vite.ts writes), in parallel with the engine, and posts the bytes here when they are
// here. The worker reports the steps of its start to the page, which shows them in its splash
// (`NarratorProgress`), and writes the time of the load to the console.

import {
  type AulaVoiceParts,
  britishPhonemizer,
  KOKORO_VOCAB,
  speakAulaVoice,
  timeAulaVoice,
} from "@beff/aula-narration";
import { aulaVoiceModel } from "@beff/aula-narration/tts";

import { type NarratorProgress, narratorEndpoint } from "./protocol.ts";

// The port to the build worker, from the page: the requests come on it, and the answers and an
// error that no code handles go on it.
const endpoint = narratorEndpoint(self);
const post = endpoint.post;

/** Tells the page how far the load is. */
function report(progress: NarratorProgress): void {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(progress);
}

async function load(): Promise<AulaVoiceParts> {
  const bytes = await endpoint.weights;
  const start = performance.now();
  report({ kind: "start" });
  const model = await aulaVoiceModel(bytes);
  const parts = { model, phonemize: britishPhonemizer(new Set(KOKORO_VOCAB.keys())) };
  // The first call of each path is slow (the phonemizer and the model's code start): a clock and
  // a speech of one word run now, before the first request of the build.
  await timeAulaVoice(parts, ["Ready."]);
  await speakAulaVoice(parts, ["Ready."]);
  console.log(`aula: narrator model loaded in ${((performance.now() - start) / 1000).toFixed(1)} s`);
  report({ kind: "ready" });
  return parts;
}

const ready = load();
// One request at a time.
let queue: Promise<void> = Promise.resolve();

endpoint.requests(({ id, kind, words }) => {
  queue = queue.then(async () => {
    if (kind === "time") {
      post({ kind: "timing", id, ...(await timeAulaVoice(await ready, words)) });
      return;
    }
    const speech = await speakAulaVoice(await ready, words);
    post({ kind: "speech", id, ...speech }, [speech.samples.buffer]);
  });
});

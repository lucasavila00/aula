// The aula-voice narrator worker (the page starts it when it opens: start.ts), an entry file:
// aula-voice's weight file on aula's engine (aula-tts, `@beff/aula-narration/tts`, as in the CLI),
// with misaki (in the engine) as its text front end, and the pipeline of @beff/aula-narration. It
// needs no WebGPU.
//
// It downloads the weight file: from the site (beside its page) in a site, and from the server in the build
// of `aula web`, which serves the file of the CLI's model cache (vite.ts). The worker reports the
// bytes that arrive and the steps of its start to the page, which shows them in its splash
// (`NarratorProgress`), and writes the time of the load to the console.

import weights from "virtual:aula-voice.avw?url";

import {
  type AulaVoiceParts,
  britishPhonemizer,
  KOKORO_VOCAB,
  speakAulaVoice,
  timeAulaVoice,
} from "@beff/aula-narration";
import { aulaVoiceModel } from "@beff/aula-narration/tts";

import { readWithProgress } from "./download.ts";
import { type NarratorProgress, narratorEndpoint } from "./protocol.ts";

// The port to the build worker, from the page: the requests come on it, and the answers and an
// error that no code handles go on it.
const endpoint = narratorEndpoint(self);
const post = endpoint.post;

/** The weight file. It comes from the site (the build checked its SHA-256) or from the server of
 * `aula web` (the CLI checked it), so the page checks no hash. */
async function download(): Promise<Uint8Array> {
  const response = await fetch(weights);
  if (!response.ok) throw new Error(`${weights}: HTTP ${String(response.status)}`);
  return readWithProgress(
    response,
    (received, total) => report({ kind: "download", received, total }),
    () => performance.now(),
  );
}

/** Tells the page how far the load is. */
function report(progress: NarratorProgress): void {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(progress);
}

async function load(): Promise<AulaVoiceParts> {
  const start = performance.now();
  const bytes = await download();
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

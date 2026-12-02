// The tiny-voca narrator worker (the page starts it: start.ts), an entry file: tiny-voca's weight
// file on aula's engine (aula-tts, `@beff/aula-narration/tts`, as in the CLI), with dizione as its
// text front end, and the pipeline of @beff/aula-narration. It needs no WebGPU.
//
// It starts when the page makes the narrator (choice.ts): when the page opens, or at the choice.
// It downloads the weight file (20 MB; the build puts the pinned file of aula-voice's release in
// the site: vite.ts) and dizione's phonemizer tables (2.5 MB) from the site. It posts each step
// (@beff/aula-narration's steps.ts) as a status: the bytes of the download, then the start.

import tables from "dizione/phonemizer.gguf?url";
import weights from "virtual:aula-tiny-voca.avw?url";

import {
  type DownloadProgress,
  downloadProgress,
  speakTinyVoca,
  startStep,
  TINY_VOCA_FILES,
  type TinyVocaParts,
} from "@beff/aula-narration";
import { tinyVocaModel } from "@beff/aula-narration/tts";
import { PHONEMIZER_BYTES, phonemizerOf } from "dizione";

import { narratorEndpoint } from "./protocol.ts";

// The port to the build worker, from the page: the requests come on it, and the answers, the
// steps and an error that no code handles go on it.
const endpoint = narratorEndpoint(self);
const post = endpoint.post;

const status = (text: string): void => {
  post({ kind: "status", text });
};

/** The bytes at `url` (`size` bytes), with their progress in `progress`. The files come from the
 * site, and the build checked the weight file's SHA-256, so the page checks no hash. */
async function download(url: string, size: number, progress: DownloadProgress): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return progress.read(response, size);
}

async function load(): Promise<TinyVocaParts> {
  const file = TINY_VOCA_FILES.weights;
  // The sizes are pinned, so the first step already has the full total.
  const progress = downloadProgress(status, file.bytes + PHONEMIZER_BYTES);
  const [avw, phonemizer] = await Promise.all([
    download(weights, file.bytes, progress),
    download(tables, PHONEMIZER_BYTES, progress),
  ]);
  status(startStep(1, 2, "the engine and the model"));
  const model = await tinyVocaModel(new Uint8Array(avw));
  status(startStep(2, 2, "the phonemizer"));
  const phonemize = await phonemizerOf(phonemizer);
  status("");
  return { model, phonemize };
}

const ready = load();
// One request at a time.
let queue: Promise<void> = Promise.resolve();

endpoint.requests(({ id, text, speed }) => {
  queue = queue.then(async () => {
    const speech = speakTinyVoca(await ready, text, speed);
    post({ kind: "speech", id, ...speech }, [speech.samples.buffer]);
  });
});

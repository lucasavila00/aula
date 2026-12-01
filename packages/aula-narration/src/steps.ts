// The steps of a narrator that a person sees (`Narrator.onStatus`), the same for every narrator:
// the download (the bytes received and the total), the start (each part, with its number), and
// the speech of a cue.
//
// A step is a short phrase with no capital and no end mark ("downloading the narrator, 12 of
// 29 MB"). So the web app's build can put it in its own line ("Narrating chapter 1 of 9:
// downloading the narrator, 12 of 29 MB"), and the narrator setting can show it as a sentence.
// "" is no step: the narrator is ready, or it speaks as usual. The build names the cue that the
// narrator speaks.
//
// `watchSteps` adds "longer than usual" to a step that does not change for `SLOW_STEP`, and gives a
// step to a speech that takes that long, for every narrator.

import type { Speech } from "./kokoro.ts";
import type { Narrator } from "./narrator.ts";

/** Milliseconds after which a step that did not change says that it takes longer than usual. */
export const SLOW_STEP = 30_000;

/** The text that `watchSteps` adds to a slow step. */
export const SLOW_SUFFIX = " (longer than usual)";

/** The step of a speech that takes longer than `SLOW_STEP`. */
export const SLOW_SPEECH = "the speech takes longer than usual";

const MB = 1_000_000;

/** A function that does nothing. */
const nothing = (): void => undefined;

/** The download step: `received` bytes of `total` (0 when the total is not known). */
export function downloadStep(received: number, total: number): string {
  const got = String(Math.floor(received / MB));
  return total > 0
    ? `downloading the narrator, ${got} of ${String(Math.max(1, Math.round(total / MB)))} MB`
    : `downloading the narrator, ${got} MB`;
}

/** The start step: part `index` (from 1) of `count`, `what` it starts. */
export const startStep = (index: number, count: number, what: string): string =>
  `starting the narrator, ${String(index)} of ${String(count)}: ${what}`;

/** `step` as a sentence, for the narrator setting. */
export const stepSentence = (step: string): string => `${step.charAt(0).toUpperCase()}${step.slice(1)}…`;

/** The total of a response body: its `Content-Length` when it counts the bytes that the stream
 * gives (no `Content-Encoding`), else 0. */
function lengthOf(response: Response): number {
  if (response.headers.get("Content-Encoding") !== null) return 0;
  const length = Number(response.headers.get("Content-Length"));
  return Number.isFinite(length) && length > 0 ? length : 0;
}

/** The progress of several downloads at the same time, as one download step. */
export interface DownloadProgress {
  /** The bytes of `response`'s body. `size` is its known size in bytes, else the body's
   * `Content-Length` is the total. */
  read(response: Response, size?: number): Promise<ArrayBuffer>;
}

/** Downloads that post each change of their step (all the bytes received, of all the totals) to
 * `changed`. `total` is the size in bytes of all the downloads, when the narrator knows it: then
 * the first step, before any response, already has the full total. Else the total is known when
 * the total of each body is known. */
export function downloadProgress(changed: (step: string) => void, total = 0): DownloadProgress {
  const files: { received: number; total: number }[] = [];
  let shown = "";
  const show = (): void => {
    const received = files.reduce((sum, file) => sum + file.received, 0);
    const known =
      total > 0
        ? total
        : files.every((file) => file.total > 0)
          ? files.reduce((sum, file) => sum + file.total, 0)
          : 0;
    const step = downloadStep(received, known);
    if (step === shown) return;
    shown = step;
    changed(step);
  };
  if (total > 0) show();
  return {
    read: async (response, size) => {
      const file = { received: 0, total: size ?? lengthOf(response) };
      files.push(file);
      show();
      const body = response.body;
      if (!body) {
        const bytes = await response.arrayBuffer();
        file.received = bytes.byteLength;
        show();
        return bytes;
      }
      const chunks: Uint8Array[] = [];
      const reader = body.getReader();
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        chunks.push(chunk.value);
        file.received += chunk.value.byteLength;
        show();
      }
      const bytes = new Uint8Array(file.received);
      let at = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, at);
        at += chunk.byteLength;
      }
      return bytes.buffer;
    },
  };
}

/** A timer: `after` runs `run` after `ms` milliseconds, unless the function that it returns
 * cancels it. */
export interface StepTimer {
  after(ms: number, run: () => void): () => void;
}

/** The speech of `narrator`, with each of its steps posted to `changed`. A step that does not
 * change for `SLOW_STEP` gets `SLOW_SUFFIX`, and a speech with no step that takes `SLOW_STEP`
 * gets the step `SLOW_SPEECH`. */
export function watchSteps(
  narrator: Narrator,
  timer: StepTimer,
  changed: (step: string) => void,
): (text: string, speed: number) => Promise<Speech> {
  let step = "";
  let speaking = false;
  /** The last text posted to `changed`. */
  let posted = "";
  const post = (text: string): void => {
    if (text === posted) return;
    posted = text;
    changed(text);
  };
  let cancel = nothing;
  /** Posts `text`, and starts the timer of its slow text again. */
  const show = (text: string): void => {
    cancel();
    cancel = nothing;
    post(text);
    const slow = text !== "" ? `${text}${SLOW_SUFFIX}` : speaking ? SLOW_SPEECH : "";
    if (slow !== "") {
      cancel = timer.after(SLOW_STEP, () => {
        post(slow);
      });
    }
  };
  narrator.onStatus((text) => {
    step = text;
    show(text);
  });
  // The callers narrate one text at a time.
  return async (text, speed) => {
    speaking = true;
    if (step === "") show("");
    try {
      return await narrator.speak(text, speed);
    } finally {
      speaking = false;
      if (step === "") show("");
    }
  };
}

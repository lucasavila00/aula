// The fake voices of the tests take the place of the voice worker of the page (aula-player's workers/voice-worker.ts), so
// CI downloads no model. The init script `voiceSwap` answers `new Worker(…, { name: "aula-voice" })` with a fake worker:
// it gets the weight file and the port of the paint worker, as the real one, and asks `window.testVoice` for the
// speech of each sentence. A second init script sets that function. The paint worker is real.
//
// A fake gets no text: the paint worker asks for a sentence by its tokens, and the build saved its exact length. So a
// fake gives that number of samples.
//
// Playwright serializes each init script into the page: it uses nothing from this module.

import type { BrowserContext, Page } from "@playwright/test";

declare global {
  interface Window {
    /** The speech of the next sentence, which has `length` samples at 48 kHz: its samples, or the message of an error
     * that stops the voice worker. */
    testVoice(length: number): Promise<Float32Array<ArrayBuffer> | string>;
  }
}

/** The init script that puts a fake in the place of the voice worker. */
function voiceSwap(): void {
  class FakeVoiceWorker extends EventTarget {
    constructor() {
      super();
      // The page listens after this constructor.
      queueMicrotask(() => {
        this.say({ kind: "ready" });
      });
    }
    say(data: unknown): void {
      this.dispatchEvent(new MessageEvent("message", { data }));
    }
    postMessage({ id, arg: { port } }: { id: number; arg: { port: MessagePort } }): void {
      // oxlint-disable-next-line typescript/no-misused-promises -- the worker of the page has the same handler of an error
      port.addEventListener("message", async ({ data: [start = 0, end = 0] }: MessageEvent<Uint32Array>) => {
        // The voice gives 0.15 s before the sound of a sentence and 0.2 s after it. The sound has the 24,000 samples a
        // second of the model, and the speech has 48,000.
        const samples = await window.testVoice(2 * (end - start) + 0.35 * 48_000);
        if (typeof samples === "string")
          this.say({ kind: "crash", crash: { message: samples, place: null, stack: [] } });
        else port.postMessage({ kind: "speech", samples }, [samples.buffer]);
      });
      port.start();
      port.postMessage({ kind: "ready" });
      this.say({ kind: "result", id, value: undefined });
    }
    terminate(): void {
      // The real worker stops: nothing to stop in the fake.
    }
  }
  Object.defineProperty(window, "Worker", {
    value: new Proxy(Worker, {
      construct: (real, args: [URL | string, (WorkerOptions | null | undefined)?]): object =>
        args[1]?.name === "aula-voice" ? new FakeVoiceWorker() : Reflect.construct(real, args),
    }),
  });
}

/** Puts the fake voice `script` (it sets `window.testVoice`) in the pages of `target`, with its argument `arg`. */
export async function fakeVoice(
  target: Page | BrowserContext,
  script: (arg: number) => void,
  arg: number,
): Promise<void> {
  await target.addInitScript(voiceSwap);
  await target.addInitScript(script, arg);
}

/** A voice that gives each speech, silence, after `ms` milliseconds. */
export function quietVoice(ms: number): void {
  window.testVoice = (length) =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(new Float32Array(length));
      }, ms);
    });
}

/** A voice that gives no speech. */
export function idleVoice(): void {
  window.testVoice = () => new Promise(() => undefined);
}

/** A voice that says a tone of 220 Hz, 0.25 s long, in each 0.3 s, `ms` milliseconds after each request. */
export function toneVoice(ms: number): void {
  const rate = 48_000;
  const edge = 0.02 * rate;
  window.testVoice = (length) => {
    const samples = new Float32Array(length);
    for (let from = 0; from + 0.25 * rate <= length; from += 0.3 * rate)
      for (let i = 0; i < 0.25 * rate; i++) {
        const envelope = Math.min(1, i / edge, (0.25 * rate - 1 - i) / edge);
        samples[from + i] = 0.3 * envelope * Math.sin((2 * Math.PI * 220 * i) / rate);
      }
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve(samples);
      }, ms);
    });
  };
}

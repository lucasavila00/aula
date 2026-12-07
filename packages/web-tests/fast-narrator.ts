// An init script (`page.addInitScript(fastNarrators, speakMs)`) that puts a fake in place of the
// narrator workers of the Pages build (Vite's assets/worker-<hash>.js and
// assets/aula-voice-worker-<hash>.js), so CI downloads no model. It gives the clock of a cue at
// once, and speaks each cue after `speakMs` milliseconds, as a fast narrator does: the speech is
// silence with even word times. Other workers are real.
//
// Playwright serializes the function into the page: it uses nothing from this module.
export function fastNarrators(speakMs: number): void {
  /** The speech of the words `given`: silence with even word times. */
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- an init script runs in the page, with only its own scope
  const speech = (given: string[]) => {
    const words = given.map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
    return { words, samples: new Float32Array(Math.round(24_000 * 0.3 * Math.max(1, words.length))) };
  };
  // The page gives the fake a port to the build: the requests come on that port, and the fake
  // answers on it.
  class FakeNarrator extends EventTarget {
    postMessage({ port }: { port?: MessagePort }): void {
      // The page's second message is the weight file: the fake needs no model.
      if (!port) return;
      port.addEventListener(
        "message",
        ({ data: { id, kind, words: given } }: MessageEvent<{ id: number; kind: string; words: string[] }>) => {
          // The clock of a cue: the length and the word times of its speech, at once.
          if (kind === "time") {
            const { words, samples } = speech(given);
            port.postMessage({ kind: "timing", id, samples: samples.length, sampleRate: 24_000, words });
            return;
          }
          setTimeout(() => {
            const { words, samples } = speech(given);
            port.postMessage({ kind: "speech", id, samples, sampleRate: 24_000, words }, [samples.buffer]);
          }, speakMs);
        },
      );
      port.start();
    }
    terminate(): void {
      // Nothing to stop.
    }
  }
  Object.defineProperty(window, "Worker", {
    value: new Proxy(Worker, {
      construct: (real, args: [URL | string, WorkerOptions?]) =>
        /\/assets\/(?:aula-voice-)?worker-[^/]*\.js$/.test(String(args[0]))
          ? new FakeNarrator()
          : Reflect.construct(real, args),
    }),
  });
}

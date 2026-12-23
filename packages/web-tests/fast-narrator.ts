// A fake narrator (`fakeNarrator(page, fastNarrators, speakMs)`, narrator-swap.ts), so CI
// downloads no model. It gives the clock of a cue at once, and speaks each cue after `speakMs`
// milliseconds, as a fast narrator does: the speech is silence with even word times.
//
// Playwright serializes the function into the page: it uses nothing from this module.
export function fastNarrators(speakMs: number): void {
  /** The speech of the words `given`: silence with even word times. */
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- an init script runs in the page, with only its own scope
  const speech = (given: string[]) => {
    // The sample where each word starts, at 24 kHz.
    const words = Uint32Array.from({ length: given.length }, (_, i) => Math.round(24_000 * 0.3 * i));
    return { words, samples: new Float32Array(Math.round(24_000 * 0.3 * Math.max(1, words.length))) };
  };
  window.aulaNarrator = (port) => {
    port.addEventListener(
      "message",
      ({ data: { id, words: given } }: MessageEvent<{ id: number; words: string[] }>) => {
        setTimeout(() => {
          const { words, samples } = speech(given);
          port.postMessage(
            {
              kind: "speech",
              id,
              samples,
              sampleRate: 24_000,
              seconds: samples.length / 24_000,
              words,
              sentences: undefined,
            },
            [samples.buffer],
          );
        }, speakMs);
      },
    );
    port.start();
  };
}

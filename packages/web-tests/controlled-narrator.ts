// An init script (`fakeNarrator(page, controlledNarrator)`, narrator-swap.ts) for the playback tests. It puts two
// things in the page:
//
// - A fake in place of the page's narrator (narrator-swap.ts). For each speech, it calls
//   `window.narrate`, a function that the test exposes: the test can hold a speech (a slow or busy
//   narrator) or fail it. The build worker is real. CI downloads no model.
// - A record of each sound of the video that the page starts (`window.sounds`): the time
//   (`performance.now()`) when the sound starts to play. The player's audio worklet says it: a
//   segment of its clock where the position moves.
//
// Playwright serializes the function into the page: it uses nothing from this module.

declare global {
  interface Window {
    /** The answer of the test to one speech: the number of silent samples and the word times,
     * or an error. */
    narrate(words: string[]): Promise<{ samples: number; words: number[] } | { error: string }>;
    /** The time when each sound of the video starts to play, in `performance.now()` milliseconds. */
    sounds: number[];
  }
}

export function controlledNarrator(): void {
  class FakeNarrator extends EventTarget {
    port: MessagePort | null | undefined = null;
    postMessage({ port }: { port?: MessagePort | null | undefined }): void {
      // The page's second message is the weight file: the fake needs no model.
      if (!port) return;
      this.port = port;
      port.addEventListener("message", (event: MessageEvent<{ id: number; words: string[] }>) => {
        const { id, words } = event.data;
        void window.narrate(words).then((answer) => {
          if ("error" in answer) {
            port.postMessage({ kind: "error", message: answer.error, stack: "" });
            return;
          }
          const samples = new Float32Array(answer.samples);
          port.postMessage(
            {
              kind: "speech",
              id,
              samples,
              sampleRate: 24_000,
              seconds: samples.length / 24_000,
              words: Uint32Array.from(answer.words),
              sentences: undefined,
            },
            [samples.buffer],
          );
        });
      });
      port.start();
    }
    terminate(): void {
      // The real worker stops: nothing to stop in the fake.
    }
  }
  window.aulaNarrator = (port) => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- the method of the fake
    new FakeNarrator().postMessage({ port });
  };
  window.sounds = [];
  // Each start of the sound: a segment of the clock of the player's worklet where the position
  // moves, from audio time `time`.
  class Watched extends AudioWorkletNode {
    constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions | null | undefined) {
      super(context, name, options == null ? undefined : options);
      if (name !== "aula-player") return;
      this.port.addEventListener(
        "message",
        (event: MessageEvent<{ kind: string; moving?: boolean | null | undefined; time: number }>) => {
          if (event.data.kind !== "segment" || !event.data.moving) return;
          window.sounds.push(window.performance.now() + Math.max(0, event.data.time - context.currentTime) * 1000);
        },
      );
    }
  }
  Object.defineProperty(window, "AudioWorkletNode", { value: Watched });
}

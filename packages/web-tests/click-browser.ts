// An init script (`page.addInitScript(clickBrowser)`) for the tests that open a project zip, in
// both builds. It puts two fakes in the page:
//
// - The narrator: Vite's assets/aula-voice-worker-<hash>.js is a fake that answers each speech
//   at once with silence and even word times, and each clock (`time`) with the length and the
//   word times of its speech. CI downloads no model. The build worker is real.
// - The sound: a browser that starts the sound only in a click, as Safari does, and as Chrome does
//   before the first click on the page. Each audio context starts "suspended". A `resume()`
//   during a click (a trusted click, pointer or key event, until the end of its task) starts it,
//   in a later task.
//   A `resume()` at another time stays pending until the context runs. Playwright gives a user
//   activation to each `page.evaluate`, so the test cannot use the browser's own rule.
//
// It records each sound of the page in `window.videoSounds`: the count of the sounds that
// started. Playwright serializes the function into the page: it uses nothing from this module.

declare global {
  interface Window {
    /** The count of the sounds of the video that the page started. */
    videoSounds: number;
  }
}

export function clickBrowser(): void {
  class FakeNarrator extends EventTarget {
    postMessage({ port }: { port?: MessagePort }): void {
      // The page's second message is the weight file: the fake needs no model.
      if (!port) return;
      port.addEventListener("message", (event: MessageEvent<{ id: number; kind: string; words: string[] }>) => {
        const { id, kind, words } = event.data;
        const times = words.map((word, i) => ({ text: word, start: i * 0.3, end: i * 0.3 + 0.25 }));
        const length = Math.round(24_000 * 0.3 * Math.max(1, words.length));
        if (kind === "time") {
          port.postMessage({ kind: "timing", id, samples: length, sampleRate: 24_000, words: times });
          return;
        }
        const samples = new Float32Array(length);
        port.postMessage({ kind: "speech", id, samples, sampleRate: 24_000, words: times }, [samples.buffer]);
      });
      port.start();
    }
    terminate(): void {
      // The real worker stops: nothing to stop in the fake.
    }
  }
  Object.defineProperty(window, "Worker", {
    value: new Proxy(Worker, {
      construct: (real, args: [URL | string, WorkerOptions?]) =>
        /\/assets\/aula-voice-worker-[^/]*\.js$/.test(String(args[0]))
          ? new FakeNarrator()
          : Reflect.construct(real, args),
    }),
  });

  /** True during a click: from a trusted event to the end of its task. */
  let clicking = false;
  for (const type of ["click", "pointerdown", "pointerup", "keydown"]) {
    window.addEventListener(
      type,
      (event) => {
        if (!event.isTrusted) return;
        clicking = true;
        setTimeout(() => {
          clicking = false;
        }, 0);
      },
      { capture: true },
    );
  }
  class ClickAudio extends AudioContext {
    /** True after a `resume()` during a click. */
    started = false;
    override resume(): Promise<void> {
      if (clicking) {
        // As in a browser, the context runs in a later task, after the click. (Here the real
        // context runs already, and its `resume()` resolves at once.)
        return super.resume().then(
          () =>
            new Promise((resolve) => {
              setTimeout(() => {
                if (!this.started) {
                  this.started = true;
                  this.dispatchEvent(new Event("statechange"));
                }
                resolve();
              }, 0);
            }),
        );
      }
      return new Promise((resolve) => {
        const running = (): void => {
          if (!this.started) return;
          this.removeEventListener("statechange", running);
          resolve();
        };
        this.addEventListener("statechange", running);
      });
    }
  }
  // The state is "suspended" until a click starts the context.
  Object.defineProperty(ClickAudio.prototype, "state", {
    get(this: ClickAudio): unknown {
      return this.started ? Reflect.get(BaseAudioContext.prototype, "state", this) : "suspended";
    },
  });
  Object.defineProperty(window, "AudioContext", { value: ClickAudio });

  window.videoSounds = 0;
  // Each start of the sound: a segment of the clock of the player's worklet where the position
  // moves.
  class Watched extends AudioWorkletNode {
    constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
      super(context, name, options);
      if (name !== "aula-player") return;
      this.port.addEventListener("message", (event: MessageEvent<{ kind: string; moving?: boolean }>) => {
        if (event.data.kind === "segment" && event.data.moving) window.videoSounds++;
      });
    }
  }
  Object.defineProperty(window, "AudioWorkletNode", { value: Watched });
}

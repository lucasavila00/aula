// An init script (`clickToHear(page)`) for the tests that play a video in a new page. It puts a fake voice in the page
// that gives each speech at once (`quietVoice` of fake-voice.ts), and a browser that starts the sound only in a click:
//
// - Safari does so, and Chrome before the first click on the page. Each audio context starts "suspended". A `resume()`
//   during a click (a trusted click, pointer or key event, until the end of its task) starts it,
//   in a later task.
//   A `resume()` at another time stays pending until the context runs. Playwright gives a user
//   activation to each `page.evaluate`, so the test cannot use the browser's own rule.
//
// It records each sound of the page in `window.videoSounds`: the count of the sounds that
// started. Playwright serializes the function into the page: it uses nothing from this module.

import type { Page } from "@playwright/test";

import { fakeVoice, quietVoice } from "./fake-voice.ts";

declare global {
  interface Window {
    /** The count of the sounds of the video that the page started. */
    videoSounds: number;
  }
}

/** Puts the voice and the browser in the page. */
export async function clickToHear(page: Page): Promise<void> {
  await fakeVoice(page, quietVoice, 0);
  await page.addInitScript(clickBrowser);
}

function clickBrowser(): void {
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
    constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions | null | undefined) {
      super(context, name, options == null ? undefined : options);
      if (name !== "aula-player") return;
      this.port.addEventListener(
        "message",
        (event: MessageEvent<{ kind: string; moving?: boolean | null | undefined }>) => {
          if (event.data.kind === "segment" && event.data.moving) window.videoSounds++;
        },
      );
    }
  }
  Object.defineProperty(window, "AudioWorkletNode", { value: Watched });
}

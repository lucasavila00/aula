// An init script (`clickToHear(page)`) for the tests that play a video in a new page. It puts a fake voice in the page
// that gives each speech at once (`quietVoice` of fake-voice.ts), and a browser that starts the sound only in a click:
//
// Safari does so, and Chrome before the first click on the page: a `play()` at another time than in a click (a trusted
// click, pointer or key event, until the end of its task) rejects. Playwright gives a user activation to each
// `page.evaluate`, so the test cannot use the browser's own rule.
//
// It records each sound of the page in `window.sounds` (sound-starts.ts). Playwright serializes the function into the page:
// it uses nothing from this module.

import type { Page } from "@playwright/test";

import { fakeVoice, quietVoice } from "./fake-voice.ts";
import { countStarts } from "./sound-starts.ts";

/** Puts the voice and the browser in the page. */
export async function clickToHear(page: Page): Promise<void> {
  await fakeVoice(page, quietVoice, 0);
  await page.addInitScript(countStarts);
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
  class ClickAudio extends Audio {
    /** True after a `play()` during a click. */
    started = false;
    override play(): Promise<void> {
      this.started ||= clicking;
      return this.started ? super.play() : Promise.reject(new DOMException("no click", "NotAllowedError"));
    }
  }
  Object.defineProperty(window, "Audio", { value: ClickAudio });
}

// An init script (`page.addInitScript(countStarts)`) for the tests that wait for the sound of a page. Playwright serializes
// the function into the page: it uses nothing from this module.

declare global {
  interface Window {
    /** The time when each sound of the page starts to play, in `performance.now()` milliseconds. */
    sounds: number[];
  }
}

/** Keeps each start of the page's audio element in `window.sounds`. */
export function countStarts(): void {
  window.sounds = [];
  class Watched extends Audio {
    constructor() {
      super();
      this.addEventListener("playing", () => {
        // The first second of the element is the silence that a click starts (sound-output.ts of @beff/aula-voice).
        if (this.currentTime >= 1 && !this.paused) window.sounds.push(window.performance.now());
      });
    }
  }
  Object.defineProperty(window, "Audio", { value: Watched });
}

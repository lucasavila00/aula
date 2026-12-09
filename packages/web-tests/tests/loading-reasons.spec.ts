import type { Locator } from "@playwright/test";

import { expect, test } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { indicatorOnStage } from "../on-stage.ts";

// The loading indicator names the step that the player waits for (#986), on the site of the
// examples with a fake narrator. A test holds one step, and checks the text of the indicator:
// - the build: the engine of the build does not load, so the video has no timeline;
// - the drawing: the narrator holds each clock (`time`), so no chapter is drawn.
// The music (audio-ready.spec.ts), the narration (pages.spec.ts) and the load of a voice
// (voices.spec.ts) have their own tests.
//
// The splash stays while no chapter is drawn: the test clicks under it (`clickUnder`).

declare global {
  interface Window {
    /** Resolves when the test lets the narrator give a clock. */
    clockGate(): Promise<void>;
  }
}

const VIDEO = "Bank Funding and Solvency";

// https://github.com/microsoft/playwright/issues/43967: in Playwright's Firefox build 1572, a read
// of `ariaLabelledByElements` in Playwright's world and then in the page's world crashes the page.
// It still crashes on Playwright 1.65.2, which has that build. `locator.dispatchEvent` resolves a
// role locator with a name in the page's world, after `toBeVisible` resolved it in Playwright's
// world. Firefox build 1575 has the fix: with a Playwright that has it,
// `locator.dispatchEvent("click")` can come back.

/** Clicks `target` under the splash: the page dispatches a click event on the element that the
 * locator finds. */
async function clickUnder(target: Locator): Promise<void> {
  await target.evaluate((element) => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true }));
  });
}

/** A fake narrator that gives each clock when `window.clockGate` resolves, and speaks silence at
 * once. Playwright serializes it into the page: it uses nothing from this module. */
function heldClocks(): void {
  window.aulaNarrator = (port) => {
    port.addEventListener(
      "message",
      ({ data: { id, kind, words } }: MessageEvent<{ id: number; kind: string; words: string[] }>) => {
        const times = words.map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
        const samples = Math.round(24_000 * 0.3 * Math.max(1, words.length));
        if (kind === "time") {
          void window.clockGate().then(() => {
            port.postMessage({ kind: "timing", id, samples, sampleRate: 24_000, words: times });
          });
          return;
        }
        const sound = new Float32Array(samples);
        port.postMessage({ kind: "speech", id, samples: sound, sampleRate: 24_000, words: times }, [sound.buffer]);
      },
    );
    port.start();
  };
}

test("a slow build: the indicator says that the video is built", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 50);
  const engine = Promise.withResolvers<void>();
  await page.route(/aula\.core[^/]*\.wasm$/, async (route) => {
    await engine.promise;
    await route.fallback();
  });
  await page.goto("/");
  const video = page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO });
  await expect(video).toBeVisible({ timeout: 60_000 });
  await clickUnder(video);
  await expect(page.locator("main .player .busy")).toHaveText("Building the video…");
  await indicatorOnStage(page);
  engine.resolve();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a chapter that is not drawn: the indicator names it", async ({ page }) => {
  const clocks = Promise.withResolvers<void>();
  await page.exposeFunction("clockGate", () => clocks.promise);
  await fakeNarrator(page, heldClocks);
  await page.goto("/");
  const video = page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO });
  await expect(video).toBeVisible({ timeout: 60_000 });
  await clickUnder(video);
  const busy = page.locator("main .player .busy");
  await expect(busy).toHaveText("Drawing the title card…", { timeout: 60_000 });
  const chapter = page.getByRole("list", { name: "Chapters" }).getByRole("button").nth(2);
  await clickUnder(chapter);
  await expect(busy).toHaveText("Drawing chapter 2…");
  await expect(chapter).toHaveAttribute("aria-busy", "true");
  await indicatorOnStage(page);
  clocks.resolve();
  await expect(busy).toBeEmpty({ timeout: 60_000 });
});

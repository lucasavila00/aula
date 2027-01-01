import { expect } from "@playwright/test";

import { controlledVoice } from "../controlled-voice.ts";
import { press } from "../controls.ts";
import { fakeVoice } from "../fake-voice.ts";
import { test } from "../test.ts";

// A browser gives no animation frames to a hidden tab. The sound moves the player there, and the video plays as in a tab that
// shows (#4240). A test cannot hide a tab in each browser, so here the animation frames of the page stop. The page is the site
// of fixtures/pages/ with a fake voice (controlled-voice.ts).

declare global {
  interface Window {
    /** The audio element of the page. */
    playerSound: HTMLAudioElement;
    /** Stops the animation frames (`true`), or starts them again. */
    stopFrames(stops: boolean): void;
  }
}

/** A wait for the sound: a play that never comes fails fast. */
const WAIT = { timeout: 10_000 };

test("with no animation frames, the player asks for more sound, comes to the end, plays the next video and waits for a late voice; the picture is right when they come back", async ({
  page,
}) => {
  let asked = 0;
  /** The sentences that the voice can still speak. It holds the next ones until `release`. */
  let left = Infinity;
  const late = Promise.withResolvers<undefined>();
  await page.exposeFunction("narrate", async () => {
    asked++;
    left--;
    if (left < 0) await late.promise;
    return null;
  });
  await fakeVoice(page, controlledVoice, 0);
  await page.addInitScript(() => {
    class Kept extends Audio {
      constructor() {
        super();
        window.playerSound = this;
      }
    }
    Object.defineProperty(window, "Audio", { value: Kept });
    const frame = window.requestAnimationFrame.bind(window);
    const waiting: FrameRequestCallback[] = [];
    let stopped = false;
    window.requestAnimationFrame = (then) =>
      frame((time) => {
        if (stopped) waiting.push(then);
        else then(time);
      });
    window.stopFrames = (stops) => {
      stopped = stops;
      if (!stops) for (const then of waiting.splice(0)) frame(then);
    };
  });
  /** Where the element plays in the sound of the video, in seconds, or null when it does not move. Each generation of the
   * sound has its own 100,000 seconds of the element (sound-output.ts of @beff/aula-voice). */
  const place = () =>
    page.evaluate(() => {
      const { currentTime, paused, seeking } = window.playerSound;
      return paused || seeking || currentTime < 100_000 ? null : currentTime % 100_000;
    });
  await page.goto("/a-long-music-video/");
  const main = page.locator("main");
  const seek = page.locator("main .seek");
  // The sound of the first 60 seconds is ready, and the voice stops.
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 30_000 });
  await press(page.locator("main .play"));
  await expect(main).toHaveAttribute("data-playback", "playing");
  const ready = asked;
  await page.evaluate(() => {
    window.stopFrames(true);
  });
  await expect.poll(() => asked, WAIT).toBeGreaterThan(ready);

  // The end of the video: the countdown to the next one starts, and a screen reader gets its text.
  await seek.fill(String(Number(await seek.getAttribute("max")) - 2));
  await expect(page.getByText(/^Up next in 10: /)).toHaveCount(1, WAIT);
  expect(await place()).toBeNull();

  // The next video plays, and its voice is late after the first 10 seconds.
  left = 2;
  await page.locator(".playlist").getByRole("link", { name: "A Second Music Video" }).dispatchEvent("click");
  await expect(page).toHaveURL(/\/a-second-music-video\/$/);
  await expect.poll(place, WAIT).toBeGreaterThan(0);
  await seek.fill("5");
  await expect.poll(place, WAIT).toBeGreaterThan(5);
  await expect.poll(place, WAIT).toBeNull();
  const held = await page.evaluate(() => window.playerSound.currentTime % 100_000);
  left = Infinity;
  late.resolve(undefined);
  await expect.poll(place, WAIT).toBeGreaterThan(held + 0.5);

  await page.evaluate(() => {
    window.stopFrames(false);
  });
  await expect(main).toHaveAttribute("data-playback", "playing");
  await expect
    .poll(async () => Math.abs(Number(await seek.inputValue()) - ((await place()) ?? NaN)), WAIT)
    .toBeLessThan(1.1);
  await expect(page.locator("main .stage > canvas.frame")).toBeVisible();
});

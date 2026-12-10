import { MUSIC_HOST, MUSIC_LIBRARY } from "../../aula-narration/src/music.ts";
import { expect, test, videosTab } from "../test.ts";
import { controlledNarrator } from "../controlled-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// A video with music does not start before all of its audio is ready (#796): the speech and the
// stems of its music bed. The page is the public website (the real videos of projects/, which have
// music), with the real build worker and a fake narrator that answers at once
// (controlled-narrator.ts). The test holds the stems of the music bed on the network.

test("a video does not play before the stems of its music are loaded; the indicator shows while they load", async ({
  page,
}) => {
  let speeches = 0;
  await page.exposeFunction("narrate", (words: string[]) => {
    speeches++;
    const times = words.map((word, i) => ({ text: word, start: i * 0.3, end: i * 0.3 + 0.25 }));
    return { words: times, samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)) };
  });
  await fakeNarrator(page, controlledNarrator);
  const stems = Promise.withResolvers<void>();
  let asked = 0;
  await page.route(
    (url) => url.href.startsWith(MUSIC_HOST),
    async (route) => {
      asked++;
      // The first stem loads: the indicator counts it.
      if (asked > 1) await stems.promise;
      await route.fallback();
    },
  );
  await page.goto("/");
  await videosTab(page);
  const video = page.getByRole("list", { name: "Videos" }).getByRole("button", { name: "From Request to Video" });
  await expect(video).toBeVisible({ timeout: 60_000 });
  await video.click();
  // The narrator spoke the first cue, and the page asked for the stems: all but the music is ready.
  await expect.poll(() => speeches, { timeout: 60_000 }).toBeGreaterThan(0);
  await expect.poll(() => asked, { timeout: 60_000 }).toBeGreaterThan(1);
  // 30 animation frames (about 0.5 s) later, no sound started, and the indicator shows.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let left = 30;
        const frame = (): void => {
          left--;
          if (left <= 0) resolve();
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
  expect(await page.evaluate(() => window.sounds.length), "a sound started before the stems loaded").toBe(0);
  await expect(page.locator("main")).not.toHaveAttribute("data-playback", "playing");
  await expect(page.locator("main .player .busy")).toHaveText(
    `Loading music… 1/${String(MUSIC_LIBRARY.instruments.length)}`,
  );
  stems.resolve();
  await page.waitForFunction(() => window.sounds.length > 0, null, { timeout: 60_000, polling: 50 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing");
  await expect(page.locator("main .player .busy")).toBeEmpty({ timeout: 2_000 });
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

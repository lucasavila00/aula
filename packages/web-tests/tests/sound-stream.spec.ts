import { expect } from "@playwright/test";

import { press, twiceSpeed } from "../controls.ts";
import { type Heard, mediaServer, PREBUILT, VIDEO, videoTimes } from "../hosted-media.ts";
import { test } from "../test.ts";

// The stream of the final sound in a prebuilt page (ADR 06), in each browser: the read of an answer that is not complete,
// and the stop of a request.

test(`the player of ${PREBUILT} starts with the first seconds of an answer, and a seek asks for the sound there first`, async ({
  page,
}) => {
  const { chapters } = videoTimes();
  const asked: Parameters<Heard["rest"]>[0][] = [];
  // Each answer has its first 4 seconds, and its end waits. The player plays while 2 seconds are ready.
  const end = Promise.withResolvers<undefined>();
  await using media = await mediaServer(
    () => "http://localhost",
    () => true,
    {
      head: 4 * 48_000,
      rest: (part) => {
        asked.push(part);
        return end.promise;
      },
    },
  );
  await page.goto(`${media.url}${VIDEO}/`);
  const main = page.locator("main");
  const seek = page.getByRole("slider", { name: "Seek" });
  const at = () => seek.inputValue().then(Number);
  await press(page.locator("main .play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
  await expect.poll(at).toBeGreaterThan(0.5);

  // The middle of the last chapter that is longer than 20 seconds.
  const lengths = chapters.map(({ timeline }) => timeline.samples / 24_000);
  const chapter = lengths.findLastIndex((seconds) => seconds > 20);
  expect(chapter).toBeGreaterThan(0);
  const inside = (lengths[chapter] ?? 0) / 2;
  const place = lengths.slice(0, chapter).reduce((sum, seconds) => sum + seconds, 0) + inside;
  const before = asked.length;
  await seek.fill(String(place));
  await expect.poll(() => asked.length).toBeGreaterThan(before);
  const next = asked[before];
  expect(next?.file).toBe(chapters[chapter]?.sound);
  expect(next?.first).toBeLessThanOrEqual(inside * 48_000);
  expect(next?.last).toBeGreaterThan(inside * 48_000);
  // The end of no answer is there.
  await expect.poll(at).toBeGreaterThan(place + 0.5);

  end.resolve(undefined);
  await twiceSpeed(page);
  await expect.poll(at).toBeGreaterThan(place + 5);
  await expect(page.getByRole("alert")).toBeHidden();
  for (const { first, last } of asked) expect(last - first + 1).toBeLessThanOrEqual(480_000);
});

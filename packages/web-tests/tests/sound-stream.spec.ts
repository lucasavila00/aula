import * as timers from "node:timers/promises";

import { expect } from "@playwright/test";

import { press, twiceSpeed } from "../controls.ts";
import { type Heard, mediaServer, PREBUILT, soundFiles, VIDEO, videoTimes } from "../hosted-media.ts";
import { test } from "../test.ts";

/** The bytes of a second of a final sound. */
const SECOND = 12_000;

// The stream of the final sound in a prebuilt page (ADR 06), in each browser: the read of an answer that is not complete,
// and the stop of a request.

test(`the player of ${PREBUILT} starts with the first seconds of an answer, and a seek asks for the sound there and plays it`, async ({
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
      head: 4 * SECOND,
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
  const lengths = chapters.map(({ samples }) => samples / 48_000);
  const chapter = lengths.findLastIndex((seconds) => seconds > 20);
  expect(chapter).toBeGreaterThan(0);
  const inside = (lengths[chapter] ?? 0) / 2;
  const place = lengths.slice(0, chapter).reduce((sum, seconds) => sum + seconds, 0) + inside;
  const before = asked.length;
  await seek.fill(String(place));
  // The player sends the request of the place first, then the one of the next seconds: the server can get them in the
  // other order.
  const sound = soundFiles()[chapter];
  const byte = inside * SECOND;
  const covers = () =>
    asked.slice(before).some(({ file, first, last }) => file === sound && first <= byte && byte < last);
  await expect.poll(covers).toBe(true);
  // The end of no answer is there.
  await expect.poll(at).toBeGreaterThan(place + 0.5);

  end.resolve(undefined);
  await twiceSpeed(page);
  // After the first 4 seconds of the answer: the rest of it plays. At 2×, this takes 2.5 seconds after the sound is there.
  await expect.poll(at, { timeout: 10_000 }).toBeGreaterThan(place + 5);
  await expect(page.getByRole("alert")).toBeHidden();
  for (const { first, last } of asked) expect(last - first + 1).toBeLessThanOrEqual(10 * SECOND);
});

test("a video plays when the HTTP cache has the second part of a sound and not the first", async ({ page }) => {
  /** The bytes of a request: 10 seconds. */
  const part = 10 * SECOND;
  const sound = soundFiles()[videoTimes().chapters.findIndex(({ samples }) => samples > 20 * 48_000)] ?? "";
  expect(sound).not.toBe("");
  await using media = await mediaServer(
    () => "http://localhost",
    () => true,
    // The player asks for the second part while the answer of the first waits.
    {
      head: 0,
      rest: ({ file, first }) => (file === sound && first === 0 ? timers.setTimeout(500) : Promise.resolve()),
    },
  );
  await page.goto(`${media.url}aula-npm/player.json`);
  const size = await page.evaluate(
    async ({ url, range }) => (await (await window.fetch(url, { headers: { Range: range } })).arrayBuffer()).byteLength,
    { url: `${media.url}${VIDEO}/${sound}`, range: `bytes=${String(part)}-${String(2 * part - 1)}` },
  );
  expect(size).toBe(part);
  await page.goto(`${media.url}${VIDEO}/`);
  await expect(page.locator("main")).toHaveAttribute("data-working", "false", { timeout: 30_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

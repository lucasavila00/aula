import { expect } from "@playwright/test";

import { openChat, watched } from "../card-chat.ts";
import { clickToHear } from "../click-browser.ts";
import { mediaServer } from "../hosted-media.ts";
import { test } from "../test.ts";

// The card of aula-cloud in a chat, in each browser: the CSP of the chat applies to the frame of the player, and each
// browser has its own rules for that. cloud-app.spec.ts has the other tests of the card.

test("the card opens with the player of its video, and one click plays it", async ({ page }) => {
  await clickToHear(page);
  let sounds = 0;
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    {
      head: 0,
      rest: () => {
        sounds += 1;
        return Promise.resolve();
      },
    },
  );
  const { card, watches } = await openChat(page, media.url, () => watched(media.url));
  const player = card.frameLocator("iframe");
  // The thumbnail and the one play button of the player. The card has none.
  await expect(player.locator(".stage > canvas.frame")).toHaveAttribute("data-index", "thumbnail", { timeout: 60_000 });
  await expect(player.locator(".center-play")).toBeVisible();
  await expect(card.getByRole("button", { name: "Play" })).toHaveCount(0);
  await player.locator(".center-play").click();
  await expect(player.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The worklet says that the sound started after the player plays.
  await expect.poll(() => player.locator("main").evaluate(() => window.videoSounds)).toBe(1);
  expect(sounds).toBeGreaterThan(0);
  expect(watches()).toBe(1);
});

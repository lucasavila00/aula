import { expect } from "@playwright/test";

import { openChat, watched } from "../card-chat.ts";
import { clickToHear } from "../click-browser.ts";
import { press } from "../controls.ts";
import { ALL_SOUNDS, mediaServer } from "../hosted-media.ts";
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
  await expect(player.locator(".stage > canvas.frame")).toHaveAttribute("data-index", "thumbnail", { timeout: 15_000 });
  await expect(player.locator(".center-play")).toBeVisible();
  await expect(card.getByRole("button", { name: "Play" })).toHaveCount(0);
  await player.locator(".center-play").click();
  await expect(player.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 15_000 });
  // The sound starts after the player plays.
  await expect.poll(() => player.locator("main").evaluate(() => window.sounds.length)).toBe(1);
  expect(sounds).toBeGreaterThan(0);
  expect(watches()).toBe(1);
});

test(
  "a click on the picture beside the open menu only closes the menu, and the next click pauses",
  { tag: "@chromium" },
  async ({ page }) => {
    await clickToHear(page);
    await using media = await mediaServer(
      () => "http://127.0.0.1/",
      () => true,
      ALL_SOUNDS,
    );
    const { card } = await openChat(page, media.url, () => watched(media.url));
    const player = card.frameLocator("iframe");
    const main = player.locator("main");
    await player.locator(".center-play").click({ timeout: 15_000 });
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 15_000 });
    await press(player.getByRole("button", { name: "Settings" }), player);
    await player.getByRole("menuitem", { name: /^Speed/ }).click();
    // The last speed is there too: the menu of a small card scrolls.
    await player.getByRole("menuitemradio", { name: "3×", exact: true }).click();
    await expect(player.getByRole("menuitemradio", { name: "3×", exact: true })).toBeChecked();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 10_000 });
    const picture = player.locator("main .player");
    await picture.click({ position: { x: 20, y: 30 } });
    await expect(player.getByRole("menu")).toHaveCount(0);
    await expect(main).toHaveAttribute("data-playback", "playing");
    await picture.click({ position: { x: 20, y: 30 } });
    await expect(main).toHaveAttribute("data-playback", "paused");
  },
);

/** The URL that the CSP of the chat refuses in a frame. */
const REFUSED = "http://127.0.0.1:4002/";

test("a card whose frame the browser refuses shows an error, and a player that starts late takes its place", async ({
  page,
}) => {
  await page.clock.install();
  // The frame of the player gets a URL that the CSP refuses in place of its HTML.
  await page.addInitScript((refused) => {
    const { prototype } = HTMLIFrameElement;
    const srcdoc = Object.getOwnPropertyDescriptor(prototype, "srcdoc");
    Object.defineProperty(prototype, "srcdoc", {
      ...srcdoc,
      set(this: HTMLIFrameElement, html: string) {
        if (this.title !== "The video") {
          srcdoc?.set?.call(this, html);
          return;
        }
        this.src = refused;
        this.addEventListener("start-late", () => {
          this.removeAttribute("src");
          srcdoc?.set?.call(this, html);
        });
      },
    });
  }, REFUSED);
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    ALL_SOUNDS,
  );
  const { card } = await openChat(page, media.url, () => watched(media.url));
  const error = card.getByRole("alert");
  const frame = card.locator("iframe");
  await expect(frame).toHaveAttribute("src", REFUSED);
  await expect(error).toHaveCount(0);
  await page.clock.runFor(10_000);
  await expect(error).toHaveText("The video did not start. Open the full player.");
  await expect(card.getByRole("link", { name: "Full player" })).toBeVisible();
  await frame.dispatchEvent("start-late");
  await expect(error).toHaveCount(0);
  await expect(card.frameLocator("iframe").locator("main")).toBeAttached({ timeout: 10_000 });
});

test("a card whose player loads slowly shows no error", { tag: "@chromium" }, async ({ page }) => {
  await page.clock.install();
  const scripts = Promise.withResolvers<null>();
  await page.route(/\/aula-npm\/.*\.js$/, async (route) => {
    await scripts.promise;
    await route.continue();
  });
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    ALL_SOUNDS,
  );
  const { card } = await openChat(page, media.url, () => watched(media.url));
  const player = card.frameLocator("iframe");
  await expect(player.locator("#splash")).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(card.getByRole("alert")).toHaveCount(0);
  scripts.resolve(null);
  await expect(player.locator("main")).toBeAttached({ timeout: 10_000 });
});

import { expect } from "@playwright/test";

import { clickToHear } from "../click-browser.ts";
import { ALL_SOUNDS, EMBED_PAGE, mediaServer } from "../hosted-media.ts";
import { siteServer } from "../site-server.ts";
import { CLIENT } from "../app-server.ts";
import { test } from "../test.ts";

// The embed page of aula-cloud in a page of another site, in each browser: its header has a sandbox, and each browser has its
// own rules for that. cloud.spec.ts has the other tests of the embed page, with the real server.

test("the embed page plays its video in a page of another site", async ({ page }) => {
  await clickToHear(page);
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    ALL_SOUNDS,
  );
  await using elsewhere = await siteServer(CLIENT, (path, response) => {
    if (path !== "/") return false;
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(
      `<!doctype html><title>Another site</title><iframe src="${media.url}${EMBED_PAGE}" style="width:100%;aspect-ratio:16/9;border:0" allow="autoplay *; fullscreen *" allowfullscreen></iframe>`,
    );
    return true;
  });
  // Another site, not only another port.
  await page.goto(elsewhere.url.replace("127.0.0.1", "localhost"));
  const player = page.frameLocator("iframe");
  await expect(player.locator(".stage > canvas.frame")).toHaveAttribute("data-index", "thumbnail", { timeout: 10_000 });
  expect(await player.locator("html").evaluate(() => window.origin)).toBe("null");
  await player.locator(".center-play").click();
  await expect(player.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 10_000 });
  // The worklet says that the sound started after the player plays.
  await expect.poll(() => player.locator("main").evaluate(() => window.videoSounds)).toBe(1);
});

import { expect, test } from "@playwright/test";

import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// Captions under the picture while the narration plays (#738). The narrator is a fake so CI
// downloads no model. Captions are on by default; the captions button hides them.

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, clickBrowser);
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
});

test("captions show the spoken words while audio plays, and the toggle hides them", async ({ page }) => {
  const video = page.getByRole("list", { name: "Playlist" }).getByRole("button", { name: /Start Here/ });
  await video.click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const caption = page.locator(".stage .caption");
  await expect(caption).toBeVisible({ timeout: 60_000 });
  await expect(caption).toContainText(/A dot appears|Start Here/i);
  await page.getByRole("button", { name: "Captions" }).click();
  await expect(page.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "false");
  await expect(caption).toBeHidden();
});

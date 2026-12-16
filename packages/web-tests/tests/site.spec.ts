import { videosTab } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press, twiceSpeed } from "../controls.ts";

// A site that `aula site` made of fixtures/ (see sites.ts), served as static files, with the real
// narrator: the weight file comes from the site's copy (`--copy-assets`). shared.spec.ts tests what the site shares with
// `aula web` in fixtures.

/** The name of a video's button: its number, then its title. */
const numbered = (name: string): RegExp => new RegExp(`^\\d+\\. ${name}$`);

test.describe.configure({ mode: "serial" });

test("one click plays a video to its end with the real narrator, and Next chooses the next video", async ({ page }) => {
  await page.goto("/");
  // A short fixture video (fixtures/short): the test plays it in real time. One click on its card
  // of the landing page plays it to its end, and Next follows.
  await page.locator('.landing .card[data-id="short-dot"]').click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  const next = page.getByRole("button", { name: /^Next: \d+\. Short Formula$/ });
  await expect(next).toBeVisible();
  await next.click();
  await videosTab(page);
  await expect(page.locator("nav ol button[aria-current=true]")).toHaveAccessibleName(numbered("Short Formula"));
});

test("a video with m.MathTex loads MathJax and plays to its end", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 20);
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  // A short fixture video with one m.MathTex (fixtures/short): the test plays it in real time.
  await page.goto("/short-formula/");
  await videosTab(page);
  await expect(page.locator("nav ol button[aria-current=true]")).toHaveAccessibleName(numbered("Short Formula"));
  await press(page.locator("main button.play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 120_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".stage > canvas[data-index]")).toBeAttached();
  // The last video of its series: Next is the first video of the next series (#1642).
  await expect(page.locator("main button.next")).toHaveText("Next: 1. Two Columns");
  expect(requests.some((p) => /tex-mathjax/i.test(p))).toBe(true);
});

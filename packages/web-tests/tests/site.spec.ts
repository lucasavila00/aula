import { expect, test } from "@playwright/test";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press, twiceSpeed } from "../controls.ts";

// A site that `aula build` made of fixtures/ (see sites.ts), served as static files, with the real
// narrator: the weight file comes from the site's copy (`--copy-cdn`).

test.describe.configure({ mode: "serial" });

test("one click plays a video to its end with the real narrator", async ({ page }) => {
  await page.goto("/");
  // A short fixture video (fixtures/short): the test plays it in real time. One click on its card
  // of the landing page plays it to its end.
  await page.locator('.landing .card[data-id="short-dot"]').click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a video with no formula plays with no MathJax", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 20);
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  // No video of its playlist has a formula, in a chapter or in a thumbnail.
  await page.goto("/counter/");
  await press(page.locator("main button.play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 120_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(requests.filter((p) => /tex-mathjax/i.test(p))).toEqual([]);
});

test("a video with m.MathTex loads MathJax and plays to its end", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 20);
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  // A short fixture video with one m.MathTex (fixtures/short): the test plays it in real time.
  await page.goto("/short-formula/");
  await expect(page.locator(".video-title")).toHaveText("Short Formula");
  await press(page.locator("main button.play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 120_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".stage > canvas[data-index]")).toBeAttached();
  expect(requests.some((p) => /tex-mathjax/i.test(p))).toBe(true);
});

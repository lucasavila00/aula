import { expect, type Page, test } from "@playwright/test";

import { press } from "../controls.ts";
import { fakeVoice, quietVoice } from "../fake-voice.ts";
import { SPANISH_PORT } from "../sites.ts";

// The playlist next to a video, and the screen at the end of a video, of its article and of its slides, on the site of the fixtures, which has some playlists, and
// on the site of the Spanish fixture, which has one playlist with one video. video-page.spec.ts has the same screen in aula-cloud.

const SPANISH = `http://127.0.0.1:${SPANISH_PORT}/language-es/`;
const end = (page: Page) => page.locator(".end-screen").filter({ visible: true });

/** Opens the video at `path` and plays its end. */
async function playEnd(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator("main")).toHaveAttribute("data-working", "false", { timeout: 30_000 });
  await press(page.locator("main .play"));
  await page.locator("main .seek").press("End");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended");
}

test.beforeEach(async ({ page }) => {
  await fakeVoice(page, quietVoice, 0);
});

test("at the end of a video, the next one of its playlist is one link; a seek hides it, and a click opens the video", async ({
  page,
}) => {
  await playEnd(page, "first-video/");
  const next = page.getByRole("link", { name: "Next 4. A light theme", exact: true });
  await expect(next).toBeVisible();
  await expect(next).toHaveAttribute("href", /\/light-theme\/$/);
  await expect(page.locator("main .play")).toHaveAccessibleName("Watch again");
  // The picture has the pixels of its box, and its background is the one of the screen.
  const [drawn, shown] = await end(page)
    .locator("canvas")
    .evaluate((canvas: HTMLCanvasElement) => [canvas.width, Math.round(canvas.clientWidth * devicePixelRatio)]);
  expect(drawn).toBe(shown);
  await expect(end(page)).toHaveCSS("background-color", "rgb(246, 241, 231)");

  await page.locator("main .seek").press("ArrowLeft");
  await expect(next).toBeHidden();
  await press(page.locator("main .play"));
  await page.locator("main .seek").press("End");
  await next.click();
  await expect(page).toHaveURL(/\/light-theme\/$/);
  await expect(end(page)).toHaveCount(0);
});

test("the seek bar moves from the position of the player, not from the last place that it showed", async ({ page }) => {
  await page.clock.install({ time: 0 });
  await playEnd(page, "first-video/");
  const count = end(page).getByText("Up next in");
  const seekBar = page.locator("main .seek");
  const width = await seekBar.evaluate((bar) => bar.clientWidth);
  for (const [minute, toEnd] of [
    [1, () => seekBar.press("End")],
    [2, () => seekBar.click({ position: { x: width - 1, y: 4 } })],
  ] as const) {
    await end(page).getByRole("button", { name: "Cancel", exact: true }).click();
    // No animation frame comes after Watch again, so the bar still has the value of the end.
    await page.clock.pauseAt(minute * 60_000);
    await page.locator("main .play").click();
    await expect(count).toHaveCount(0);
    await toEnd();
    await page.clock.resume();
    await expect(count).toBeVisible();
  }
  // A click gives the bar the focus, but not the focus of the keyboard, which holds the controls on the picture.
  await expect(seekBar).toBeFocused();
  expect(await seekBar.evaluate((bar) => bar.matches(":focus-visible"))).toBe(false);
});

test("with autoplay on, the next video plays after a countdown; Cancel, a move back and the switch stop it", async ({
  page,
}) => {
  // The time of the page goes on, and the test moves it forward.
  await page.clock.install();
  await playEnd(page, "first-video/");
  await page.locator("html").evaluate((html) => {
    html.dataset["mark"] = "the first load";
  });
  const count = end(page).getByText("Up next in");
  const autoplay = page.getByRole("switch", { name: "Autoplay", exact: true });
  const again = async (): Promise<void> => {
    await press(page.locator("main .play"));
    await page.locator("main .seek").press("End");
    await expect(count).toBeVisible();
  };
  await expect(autoplay).toHaveAttribute("title", "Autoplay is on");
  await expect(count).toBeVisible();
  await page.clock.fastForward(4000);
  await expect(count).toHaveText(/^Up next in [1-6]$/);
  // A screen reader reads it one time.
  await expect(page.getByText("Up next in 10: A light theme", { exact: true })).toHaveCount(1);

  await end(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(count).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Next 4. A light theme", exact: true })).toBeFocused();
  await page.clock.fastForward(20_000);
  await expect(end(page)).toHaveText("Next4. A light theme");
  await expect(page).toHaveURL(/\/first-video\/$/);

  await again();
  await page.locator("main .seek").press("ArrowLeft");
  await expect(count).toHaveCount(0);
  await page.clock.fastForward(20_000);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "paused");
  await expect(page).toHaveURL(/\/first-video\/$/);

  // An open menu holds the countdown.
  await again();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(count).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(count).toBeVisible();
  await page.clock.fastForward(11_000);
  await expect(page).toHaveURL(/\/light-theme\/$/);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
  await expect(page.locator("html")).toHaveAttribute("data-mark", "the first load");

  await page.locator("main .seek").press("End");
  await expect(end(page)).toContainText("Short");
  await expect(count).toBeVisible();
  await autoplay.click();
  await expect(autoplay).toHaveAttribute("title", "Autoplay is off");
  await expect(count).toHaveCount(0);
  await expect(end(page)).toHaveText("ShortShort Dot");
  await page.reload();
  await expect(autoplay).toHaveAttribute("aria-checked", "false");
});

test("after the last video of a playlist comes the first one of the next playlist, at the end of the slides and of the article too", async ({
  page,
}) => {
  const next = page.getByRole("link", { name: "Short Short Dot", exact: true });
  await playEnd(page, "light-theme/");
  await expect(next).toBeVisible();

  await page.getByRole("tab", { name: "Slides", exact: true }).click();
  await expect(next).toBeHidden();
  await page.keyboard.press("End");
  await expect(next).toBeVisible();
  await expect(page.locator(".slide-dots-group").last().locator("[aria-current]")).toHaveCount(1);
  await page.keyboard.press("ArrowLeft");
  await expect(next).toBeHidden();

  await page.getByRole("tab", { name: "Article", exact: true }).click();
  await next.scrollIntoViewIfNeeded();
  await expect(next).toBeVisible();
  await next.click();
  await expect(page).toHaveURL(/\/short-dot\/$/);
});

test("a click on a video of the playlist plays it in the same document, and Back opens the one before paused", async ({
  page,
}) => {
  await page.goto("first-video/");
  const list = page.getByRole("navigation", { name: "Basics", exact: true });
  const position = list.locator(".place").filter({ visible: true });
  await expect(position).toHaveText("3 of 4");
  await expect(list.locator("[aria-current]")).toHaveText("First Video");
  await page.locator("html").evaluate((html) => {
    html.dataset["mark"] = "the first load";
  });
  const last = list.getByRole("link", { name: "A light theme" });
  await expect(last).toHaveAttribute("href", /\/light-theme\/$/);
  await last.click();
  await expect(page).toHaveURL(/\/light-theme\/$/);
  await expect(position).toHaveText("4 of 4");
  await expect(list.locator("[aria-current]")).toHaveText("A light theme");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
  await expect(page.locator("html")).toHaveAttribute("data-mark", "the first load");
  await page.goBack();
  await expect(position).toHaveText("3 of 4");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "paused");

  // On a phone, a row with the position opens the list, and a click on a video closes it.
  await page.setViewportSize({ width: 390, height: 844 });
  const row = list.getByRole("button", { name: "Basics 3 of 4" });
  await expect(last).toBeHidden();
  await row.click();
  await last.click();
  await expect(page).toHaveURL(/\/light-theme\/$/);
  await expect(last).toBeHidden();
  await expect(position).toHaveText("4 of 4");
});

test("a playlist with one video shows no list @chromium", async ({ page }) => {
  await page.goto(SPANISH);
  await expect(page.locator("main")).toHaveAttribute("data-working", "false", { timeout: 30_000 });
  await expect(page.locator(".playlist")).toHaveCount(0);
});

test("after the last video of the only playlist, there is a message with no link", async ({ page }) => {
  const message = "¡Felicidades!Ese fue el último video de Español latinoamericano.";
  await playEnd(page, SPANISH);
  await expect(end(page)).toBeVisible();
  await expect(end(page)).toHaveText(message);
  await expect(end(page).getByRole("link")).toHaveCount(0);
  await expect(page.locator("main .autoplay")).toBeHidden();
  await page.getByRole("tab", { name: "Artículo", exact: true }).click();
  await expect(end(page)).toBeVisible();
  await expect(end(page)).toHaveText(message);
});

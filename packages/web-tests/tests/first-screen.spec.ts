import { expect, type Page, test } from "@playwright/test";
import { clickToHear } from "../click-browser.ts";
import { press } from "../controls.ts";

// The first screen of a video (#3326): its thumbnail over the full picture, and one large play button. The browser of these
// tests starts the sound only in a click, as Safari does (click-browser.ts).

const VIDEO = "/bank-funding-and-solvency/";

const main = (page: Page) => page.locator("main");
/** The canvas of the stage: `data-index` names what it shows. */
const canvas = (page: Page) => page.locator(".stage > canvas.frame");
/** The large play button. After the first play it is the play button of touch. */
const large = (page: Page) => page.locator(".center-play");
const seek = (page: Page) => page.getByRole("slider", { name: "Seek" });

/** Checks the first screen of the open page: the thumbnail, the large button with the play icon, and no other button in
 * the middle. No sound started. */
async function firstScreen(page: Page): Promise<void> {
  await expect(canvas(page)).toHaveAttribute("data-index", "thumbnail", { timeout: 15_000 });
  await expect(large(page)).toBeVisible();
  await expect(large(page)).toHaveAccessibleName("Play");
  await expect(large(page).locator("svg:visible")).toHaveClass(/icon-play/);
  await expect(page.locator(".back10")).toBeHidden();
  await expect(page.locator(".forward10")).toBeHidden();
  expect(await page.evaluate(() => window.sounds.length)).toBe(0);
}

/** Checks that the video plays: its sound, and the picture of a chapter. */
async function plays(page: Page, chapter: string): Promise<void> {
  await expect(main(page)).toHaveAttribute("data-playback", "playing", { timeout: 15_000 });
  // The sound starts after the player plays.
  await expect.poll(() => page.evaluate(() => window.sounds.length)).toBe(1);
  await expect(canvas(page)).toHaveAttribute("data-index", chapter);
}

test.beforeEach(async ({ page }) => {
  await clickToHear(page);
});

test("a video opens with its thumbnail and one large play button; a click at any place of the picture plays it; a pause does not show the button again", async ({
  page,
}) => {
  await page.goto(VIDEO);
  await firstScreen(page);
  // The thumbnail has the pixels of the stage, as a frame of a chapter.
  const widths = () =>
    canvas(page).evaluate((element: HTMLCanvasElement) => [
      element.width,
      Math.round(element.getBoundingClientRect().width * window.devicePixelRatio),
    ]);
  await expect.poll(async () => new Set(await widths()).size).toBe(1);
  await page.locator(".player").click({ position: { x: 20, y: 20 } });
  await plays(page, "0");
  await expect(large(page)).toBeHidden();
  await press(page.locator("main button.play"));
  await expect(main(page)).toHaveAttribute("data-playback", "paused");
  await expect(large(page)).toBeHidden();
});

for (const [name, start] of [
  ["Space", (page: Page) => page.keyboard.press("Space")],
  ["the play button of the bar", (page: Page) => page.locator("main button.play").click()],
] as const)
  test(`${name} starts the video from its first screen`, async ({ page }) => {
    await page.goto(VIDEO);
    await firstScreen(page);
    await start(page);
    await plays(page, "0");
  });

test("a link to a later paragraph opens with the thumbnail, and a click plays from there; a seek before the first play shows the picture", async ({
  page,
}) => {
  await page.goto(`${VIDEO}?chapterNumber=2&paragraph=1`);
  await firstScreen(page);
  const position = () => seek(page).inputValue().then(Number);
  await expect.poll(position).toBeGreaterThan(1);
  const linked = await position();
  await large(page).click();
  await plays(page, "2");
  expect(await position()).toBeGreaterThanOrEqual(linked);

  await page.goto(VIDEO);
  await firstScreen(page);
  await seek(page).press("End");
  await expect(canvas(page)).not.toHaveAttribute("data-index", "thumbnail");
  await expect(main(page)).toHaveAttribute("data-playback", "paused");
  await expect(large(page)).toBeVisible();
});

for (const key of ["Space", "k"])
  test(`the first play with the key ${key} at a later paragraph goes on`, async ({ page }) => {
    await page.goto(`${VIDEO}?chapterNumber=2&paragraph=1`);
    await firstScreen(page);
    const position = () => seek(page).inputValue().then(Number);
    await expect.poll(position).toBeGreaterThan(1);
    const linked = await position();
    await page.keyboard.press(key);
    await plays(page, "2");
    await expect.poll(position).toBeGreaterThan(linked + 1);
    await expect(main(page)).toHaveAttribute("data-playback", "playing");
  });

test("when the browser refuses a start with no click, the large play button shows, and a click plays", async ({
  page,
}) => {
  // The page plays its first video at once after a load for a new version of the site (site-version.ts of aula-player).
  await page.addInitScript(() => {
    sessionStorage.setItem("/aula-plays", "1");
  });
  await page.goto(VIDEO);
  await expect(main(page)).toHaveAttribute("data-playback", "held", { timeout: 15_000 });
  await firstScreen(page);
  await expect(page.locator("main button.play")).toHaveAccessibleName("Play");
  await large(page).click();
  await plays(page, "0");
});

test.describe("with touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the first tap on the picture plays; after it, the three buttons of touch show", async ({ page }) => {
    await page.goto(VIDEO);
    await firstScreen(page);
    await page.locator(".player").tap({ position: { x: 20, y: 20 } });
    await plays(page, "0");
    // During play the controls hide, and a tap on the picture shows them.
    await expect(page.locator(".player")).toHaveAttribute("data-controls", "hidden");
    await page.locator(".player").tap({ position: { x: 20, y: 20 } });
    await large(page).tap();
    await expect(main(page)).toHaveAttribute("data-playback", "paused");
    for (const button of [".back10", ".center-play", ".forward10"]) await expect(page.locator(button)).toBeVisible();
    await expect(canvas(page)).toHaveAttribute("data-index", "0");
  });
});

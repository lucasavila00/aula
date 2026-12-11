import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { BASE_PATH } from "../sites.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The URL of each video (#904), on the site of examples/series that `aula site --base` made,
// served under a base path (sites.ts). The site is one app (#1281): a click in the list puts the
// URL and the title of the video in the page, back and forward move between the list and the
// videos, and the view switch of a video opens its article and back — deep-links.spec.ts checks
// those moves (it also runs on this base group), with no load of the page. The rules of the URL
// and the title are in aula-app's workspace.test.ts: the tests here check them with the real
// history and base path. A fake narrator speaks silence at once (fast-narrator.ts).

const SPEAK_MS = 50;

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
});

// The views of a video (#1260, #1261): the switch of a video whose theme turns its article off is
// gone. The switch moves themselves are in deep-links.spec.ts.
const views = (page: Page) => page.getByRole("navigation", { name: "Views" });

test("the article has the playlist box of the player: its header opens the list of videos with the focus on the current one, and a video with no article opens its player", async ({
  page,
}) => {
  await page.goto("start-here/article/");
  const header = page.locator(".playlist .series");
  await expect(header.locator(".series-name")).toHaveText("Series");
  await expect(header.locator(".video-meta")).toHaveText("Video 1 of 2");
  await expect(page.getByRole("list", { name: "Videos" })).toBeHidden();
  await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("list", { name: "Chapters" })).toBeVisible();
  const list = page.getByRole("list", { name: "Videos" });
  const current = list.getByRole("link", { name: "1. Start Here" });
  await expect(current).toHaveAttribute("aria-current", "page");
  await expect(current).toBeFocused();
  await header.click();
  await expect(header).toBeFocused();
  await expect(list).toBeHidden();
  await header.click();
  await list.getByRole("link", { name: "2. Next Steps" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}next-steps/`);
});

test("a chapter of the article moves to its section and puts its hash in the URL; back returns to the top; a move to another view has no hash", async ({
  page,
}) => {
  await page.goto("start-here/article/");
  const chapters = page.getByRole("list", { name: "Chapters" });
  await chapters.getByRole("link", { name: "1. A dot appears" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/article/` && url.hash === "#c1");
  await expect(page.locator("#c1")).toBeInViewport();
  await expect(chapters.getByRole("link", { name: "1. A dot appears" })).toHaveAttribute("aria-current", "page");
  await expect(views(page).getByRole("link", { name: "Article" })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/article/` && url.hash === "");
  await chapters.getByRole("link", { name: "1. A dot appears" }).click();
  await views(page).getByRole("link", { name: "Video" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/` && url.hash === "");
});

/** Opens the article of start-here in a window of `size`, scrolls it by `by` px with the wheel
 * over `over`, and checks that the page moved, then that Back from the player gives the article
 * back at its scroll. The click on "Video" must not scroll the page first (a click on a link out of
 * view scrolls to it, and Back then gives that scroll back): the link is in view at the scroll. */
async function backKeepsScroll(
  page: Page,
  size: { width: number; height: number },
  over: (page: Page) => Locator,
  by: number,
): Promise<void> {
  await page.setViewportSize(size);
  await page.goto("start-here/article/");
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Start Here");
  const top = async (): Promise<number> => (await title.boundingBox())?.y ?? Number.NaN;
  const start = await top();
  await over(page).hover();
  await page.mouse.wheel(0, by);
  await expect.poll(top).toBeLessThan(start - by / 2);
  // The scroll has ended: two reads one frame apart are the same.
  await expect
    .poll(async () => {
      const first = await top();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
      return (await top()) === first;
    })
    .toBe(true);
  const scrolled = await top();
  const video = views(page).getByRole("link", { name: "Video" });
  await expect(video).toBeInViewport({ ratio: 1 });
  await video.click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/`);
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/article/`);
  await expect.poll(top).toBe(scrolled);
}

test("Back to the article gives it back at its scroll", async ({ page }) => {
  // A short desktop window: the links of the views are below the article, and stay in view.
  await backKeepsScroll(page, { width: 1280, height: 500 }, (p) => p.getByRole("heading", { level: 1 }), 300);
});

test("on a phone, a wheel over the chapter list of the article scrolls the page, and Back gives that scroll back", async ({
  page,
}) => {
  // The side column is above the article: its chapter list is a part of the page, not a box with
  // its own scroll that keeps the wheel. A short scroll keeps the links of the views in view.
  await backKeepsScroll(
    page,
    { width: 390, height: 600 },
    (p) => p.locator(".side").getByRole("list", { name: "Chapters" }),
    40,
  );
});

test("a link into the article shows the text of that paragraph first on load, its still below the text, and the text does not move when the still is painted (#1265)", async ({
  page,
}) => {
  await page.goto("start-here/article/#c1p1");
  const wrapper = page.locator("#c1p1");
  await expect(wrapper).toBeInViewport();
  await expect(wrapper).toHaveText(/^A dot appears\./);
  // The text comes first, then the still's placeholder below it. Its box is reserved before its
  // picture is painted, so nothing moves when the app paints every still on load in
  // document order (no scrolling): the placeholder's height and place before painting are the
  // painted figure's, the text's place is the same before and after, and the inserted image
  // carries its painted size (1280×720) so its box is that box from the first frame.
  const text = wrapper.locator("p");
  const figures = wrapper.locator("figure");
  await expect(figures).toHaveCount(1);
  const before = await text.boundingBox();
  const reserved = await figures.boundingBox();
  expect(reserved).not.toBeNull();
  expect(reserved?.height ?? 0).toBeCloseTo(((reserved?.width ?? 0) * 9) / 16, 0);
  const img = figures.locator("img");
  await expect
    .poll(() => img.evaluate((element) => (element instanceof HTMLImageElement ? element.naturalWidth : 0)))
    .toBeGreaterThan(0);
  await expect(img).toHaveAttribute("alt", "a gold dot fades in at the centre");
  await expect(img).toHaveAttribute("width", "1280");
  await expect(img).toHaveAttribute("height", "720");
  const still = await figures.boundingBox();
  const painted = await img.boundingBox();
  const after = await text.boundingBox();
  expect(before?.y).toBeCloseTo(after?.y ?? -1, 0);
  expect(Math.abs((reserved?.y ?? -1) - (still?.y ?? -2))).toBeLessThan(1);
  expect(Math.abs((reserved?.height ?? -1) - (still?.height ?? -2))).toBeLessThan(1);
  expect(Math.abs((painted?.y ?? -1) - (still?.y ?? -2))).toBeLessThan(2);
  expect(Math.abs((painted?.height ?? -1) - (still?.height ?? -2))).toBeLessThan(2);
  expect((still?.y ?? 0) >= (after?.y ?? 0) + (after?.height ?? 0) - 1).toBe(true);
  // The still is the picture of the paragraph only (#1284): no docked heading (the chapter
  // title and its number, top left) in it. The gold dot is at the centre, so the top-left band
  // is the background alone, and the centre still has the dot.
  const pixels = await img.evaluate((element) => {
    if (!(element instanceof HTMLImageElement)) return { band: -1, centre: -1 };
    const canvas = document.createElement("canvas");
    canvas.width = element.naturalWidth;
    canvas.height = element.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) return { band: -1, centre: -1 };
    context.drawImage(element, 0, 0);
    // The background of the example kit, #11151B.
    const background = [0x11, 0x15, 0x1b];
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const at = (x: number, y: number): number => (y * canvas.width + x) * 4;
    const isBackground = (i: number): boolean =>
      background.every((channel, k) => Math.abs((data[i + k] ?? 0) - channel) <= 8);
    let band = 0;
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 640; x++) {
        if (!isBackground(at(x, y))) band++;
      }
    }
    // The gold dot (#EBB24C) at the centre.
    let centre = 0;
    for (let y = canvas.height / 2 - 40; y < canvas.height / 2 + 40; y++) {
      for (let x = canvas.width / 2 - 40; x < canvas.width / 2 + 40; x++) {
        const i = at(x, y);
        if (!isBackground(i)) centre++;
      }
    }
    return { band, centre };
  });
  expect(pixels.band).toBe(0);
  expect(pixels.centre).toBeGreaterThan(0);
});

test("a video whose theme turns the article off has a switch with Video and Slides, and no Article", async ({
  page,
}) => {
  await page.goto("next-steps/");
  await expect(page.locator(".video-title")).toHaveText("2. Next Steps", { timeout: 60_000 });
  await expect(views(page).getByRole("link", { name: "Video" })).toBeVisible();
  await expect(views(page).getByRole("link", { name: "Slides" })).toBeVisible();
  await expect(views(page).getByRole("link", { name: "Article" })).toHaveCount(0);
});

/** Waits until the slide `id` is settled (painted live on the canvas). */
const settled = async (page: Page, id: string): Promise<void> => {
  await page.waitForFunction(
    (want) => document.querySelector("section.slides")?.getAttribute("data-settled") === want,
    id,
  );
};

const slides = (page: Page) => page.locator("section.slides");

test("the slides of a video: a cold link to a paragraph lands settled on it, its text the name of the canvas, with the count and no player control", async ({
  page,
}) => {
  await page.goto("start-here/slides/#c1p1");
  await settled(page, "c1p1");
  await expect(page).toHaveTitle("Start Here · Slides");
  await expect(slides(page)).toHaveAttribute("data-slide", "c1p1");
  const canvas = slides(page).locator("canvas");
  await expect(canvas).toHaveAttribute("aria-label", "A dot appears.");
  await expect(canvas).toHaveAttribute("aria-describedby", "slide-alt");
  await expect(slides(page).locator("#slide-alt")).toHaveText("a gold dot fades in at the centre");
  await expect(slides(page).locator(".count")).toHaveText("3 / 3");
  // The player is hidden and paused; none of its controls show. The carousel's own do.
  await expect(page.locator("main > .player")).toBeHidden();
  await expect(slides(page).getByRole("button", { name: "Play" })).toHaveCount(0);
  await expect(slides(page).getByRole("button", { name: "Previous" })).toBeVisible();
  // The text is in the painted frame, in its own band (#1311): bright ink pixels in the
  // canvas's bottom third, where the slide's text sits on the solid band — and none above
  // it, over the picture (the gold dot is at the centre, in the top part).
  //
  // The capture must be of the presented picture, not of the canvas before it presents: in
  // WebKit the first capture after the worker paints is a blank white surface (measured
  // 1568×882, every pixel 255,255,255), and the next capture is the picture, stable from
  // then on — the same stale captures as in view-moves.spec.ts (`presented` there). So
  // capture until two in a row are the same bytes and that picture is known to be in the
  // shot: its dark background and its gold dot (#EBB24C). The test's own limit is the only
  // guard against a picture that never presents.
  const measure = async (shot: Buffer): Promise<{ band: number; above: number; dark: number; gold: number }> =>
    page.evaluate(async (base64) => {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.addEventListener("load", () => resolve(true), { once: true });
        img.addEventListener("error", () => reject(new Error("the screenshot did not decode")), { once: true });
        img.src = `data:image/png;base64,${base64}`;
      });
      const copy = document.createElement("canvas");
      copy.width = img.naturalWidth;
      copy.height = img.naturalHeight;
      const context = copy.getContext("2d");
      if (!context) return { band: -1, above: -1, dark: 0, gold: 0 };
      context.drawImage(img, 0, 0);
      const data = context.getImageData(0, 0, copy.width, copy.height).data;
      const bandTop = Math.floor((copy.height * 2) / 3);
      let band = 0;
      let above = 0;
      let dark = 0;
      let gold = 0;
      // Two pixels in from every edge: the screenshot carries the canvas's own border there.
      for (let y = 2; y < copy.height - 2; y++) {
        for (let x = 2; x < copy.width - 2; x++) {
          const at = (y * copy.width + x) * 4;
          const r = data[at] ?? 0;
          const g = data[at + 1] ?? 0;
          const b = data[at + 2] ?? 0;
          if (r > 200 && g > 200 && b > 200) {
            if (y >= bandTop) band += 1;
            else above += 1;
          }
          if (r < 80 && g < 80 && b < 80) dark += 1;
          if (Math.abs(r - 235) < 30 && Math.abs(g - 178) < 30 && Math.abs(b - 76) < 30) gold += 1;
        }
      }
      return { band, above, dark, gold };
    }, shot.toString("base64"));
  let shot = await canvas.screenshot();
  let bright = await measure(shot);
  for (;;) {
    const next = await canvas.screenshot();
    const measured = await measure(next);
    shot = next;
    bright = measured;
    if (measured.dark > 0 && measured.gold > 0) {
      const again = await canvas.screenshot();
      if (again.equals(shot)) break;
      shot = again;
      bright = await measure(shot);
    }
  }
  expect(bright.band).toBeGreaterThan(0);
  expect(bright.above).toBe(0);
});

test("the slides: Previous, the keys and Home move between slides by replace (Back leaves the slides), and the play link opens the player paused", async ({
  page,
}) => {
  await page.goto("start-here/");
  await expect(page.locator("main > .player")).toBeVisible();
  await views(page).getByRole("link", { name: "Slides" }).click();
  await settled(page, "c0");
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/slides/`);
  await slides(page).locator(".next").click();
  await settled(page, "c1");
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/slides/` && url.hash === "#c1");
  // The keys work with the focus out of a control.
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  await page.keyboard.press("ArrowRight");
  await settled(page, "c1p1");
  await expect(page).toHaveURL((url) => url.hash === "#c1p1");
  await page.keyboard.press("Home");
  await settled(page, "c0");
  await page.keyboard.press("End");
  await settled(page, "c1p1");
  // The play link opens the player at this paragraph, paused: no playback starts.
  await slides(page).getByRole("link", { name: "Play this paragraph in the video" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/` && url.hash === "#c1p1");
  await expect(page.locator("main > .player")).toBeVisible();
  await expect(page.locator("main")).not.toHaveAttribute("data-playback", "playing");
  // Back returns to the slides (the view link pushed), and Back again leaves them: the
  // slide moves between them replaced the fragment, adding no entry of their own.
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/slides/`);
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/` && url.hash === "");
});

test("the slides on a phone: a swipe moves between slides, the buttons are 44 px, and at 360 px the canvas fits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("start-here/slides/#c1p1");
  await settled(page, "c1p1");
  for (const control of [".previous", ".next, .next-video"]) {
    const box = await slides(page).locator(control).boundingBox();
    expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  }
  // A swipe right on the canvas goes to the previous slide.
  await slides(page)
    .locator(".slides-frame")
    .evaluate((element) => {
      const at = (type: string, x: number): void => {
        element.dispatchEvent(
          new PointerEvent(type, { pointerType: "touch", bubbles: true, clientX: x, clientY: 100 }),
        );
      };
      at("pointerdown", 120);
      at("pointerup", 320);
    });
  await settled(page, "c1");
  await page.setViewportSize({ width: 360, height: 740 });
  await settled(page, "c1");
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits).toBe(true);
  await expect(slides(page).locator("canvas")).toBeVisible();
});

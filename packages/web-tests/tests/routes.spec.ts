import type { Locator, Page } from "@playwright/test";

import { expect, test } from "@playwright/test";
import { BASE_PATH } from "../sites.ts";
import { fakeVoice, quietVoice } from "../fake-voice.ts";
import { playlistItems, views, waitForPage } from "../test.ts";

// The URL of each video (#904), on the site of fixtures/playlist that `aula build --base` made,
// served under a base path (sites.ts). The site is one app (#1281): a click in the list puts the
// URL and the title of the video in the page, back and forward move between the list and the
// videos, and the view switch of a video opens its article and back — deep-links.spec.ts checks
// those moves (it also runs on this base group), with no load of the page. The rules of the URL
// and the title are in aula-player's repository-state.test.ts: the tests here check them with the real
// history and base path. A fake voice speaks silence at once (fake-voice.ts).

const SPEAK_MS = 50;

test.beforeEach(async ({ page }) => {
  await fakeVoice(page, quietVoice, SPEAK_MS);
});

// The views of a video (#1260, #1261): the switch of a video whose theme turns its article off is
// gone. The switch moves themselves are in deep-links.spec.ts.

test("the root of a root playlist is the page of the playlist: no link up, its list, Play; the link up of a video goes back to it", async ({
  page,
}) => {
  await page.goto("");
  const playlist = page.locator(".playlist-page");
  await expect(playlist.getByRole("heading", { level: 1 })).toHaveText("Playlist");
  await expect(page.locator("main")).toHaveAttribute("data-view", "list");
  await expect(page.locator("main > .player")).toBeHidden();
  await expect(playlist.locator(".up-link")).toHaveCount(0);
  await expect(playlist.locator(".counts")).toHaveText("2 videos · 2 chapters");
  await expect(playlist.locator("ol.videos .item")).toHaveCount(2);
  await expect(playlist.locator("ol.videos .item").nth(0)).toHaveAttribute("data-id", "start-here");
  await expect(playlist.locator("ol.videos .item").nth(1)).toHaveAttribute("data-id", "next-steps");
  await playlist.locator(".play-first").click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/`);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await page.locator(".up-link").click();
  await expect(page).toHaveURL((url) => url.pathname === BASE_PATH);
  await expect(page.locator(".playlist-page h1")).toHaveText("Playlist");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "paused");
});

test("the loading screen of a video leaves the page: the list is not under it after the link up, or after Back", async ({
  page,
}) => {
  await page.goto("start-here/");
  // The first picture comes before React, which shows the side column.
  const up = page.locator(".side .up-link");
  await expect(up).toBeVisible({ timeout: 60_000 });
  await up.click();
  await expect(page).toHaveURL((url) => url.pathname === BASE_PATH);
  await expect(playlistItems(page)).toHaveCount(2);
  await expect(page.locator("#splash")).toHaveCount(0);
  await playlistItems(page).filter({ hasText: "Next Steps" }).click();
  await expect(up).toBeVisible();
  await page.goBack();
  await expect(playlistItems(page)).toHaveCount(2);
  await expect(page.locator("#splash")).toHaveCount(0);
});

test("the article, the slides and the Markdown have the link up to the page of the playlist, and no list of its videos", async ({
  page,
}) => {
  for (const [path, tab] of [
    ["start-here/article/", "Article"],
    ["start-here/slides/", "Slides"],
    ["start-here/article/", "Markdown"],
  ] as const) {
    await page.goto(path);
    await views(page).getByRole("tab", { name: tab }).click();
    const up = page.locator(".side .up-link");
    await expect(up, tab).toHaveText("Playlist");
    await expect(page.getByRole("list", { name: "Videos" }), tab).toHaveCount(0);
    await up.click();
    await expect(page).toHaveURL((url) => url.pathname === BASE_PATH);
    await expect(playlistItems(page)).toHaveCount(2);
  }
  await playlistItems(page).filter({ hasText: "Next Steps" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}next-steps/`);
});

/** Waits for the article of a cold load: the article shows nothing until the engine has started
 * and built the video (article.tsx), which takes several seconds (more on a loaded CI runner).
 * The splash ends when the pictures in the first view are painted, so its end is the article's readiness. */
async function articleReady(page: Page): Promise<void> {
  await expect(page.locator("#splash")).toBeHidden({ timeout: 60_000 });
}

/** True for the URL of the page `path` of the site, with no query and no fragment. */
const atPath =
  (path: string) =>
  (url: URL): boolean =>
    `${url.pathname}${url.search}${url.hash}` === `${BASE_PATH}${path}`;

test("the open slide, the Markdown view and the chapter of the article are not in the URL (ADR 48), and Back goes to the page before", async ({
  page,
}) => {
  await page.goto("start-here/");
  const chapters = page.getByRole("navigation", { name: "Chapters" });
  const row = chapters.getByRole("button", { name: "1. A dot appears" });
  // The Markdown, from the player: it opens the article.
  await views(page).getByRole("tab", { name: "Markdown" }).click();
  await expect(page.locator("main article pre.markdown")).toContainText("# Start Here", { timeout: 60_000 });
  await expect(views(page).getByRole("tab", { name: "Markdown" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(atPath("start-here/article/"));
  // A chapter shows the text again, at the heading of the chapter. Its row is the current one, and
  // keeps the focus.
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#c1")).toBeInViewport();
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(row).toBeFocused();
  await expect(views(page).getByRole("tab", { name: "Article" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(atPath("start-here/article/"));
  // Article goes to the top of the text.
  await views(page).getByRole("tab", { name: "Article" }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(row).not.toHaveAttribute("aria-current", /./);
  await page.goBack();
  await expect(page).toHaveURL(atPath("start-here/"));
  // The slides: a chapter of the side column opens its slide, and its row follows the slide.
  await views(page).getByRole("tab", { name: "Slides" }).click();
  await settled(page, "c0");
  await row.click();
  await settled(page, "c1");
  await expect(row).toHaveAttribute("aria-current", "true");
  await slides(page).getByRole("button", { name: "Previous slide" }).click();
  await settled(page, "c0");
  await expect(row).not.toHaveAttribute("aria-current", /./);
  await expect(page).toHaveURL(atPath("start-here/slides/"));
  // The open slide stays while the page is open: with the tab Slides, and with Back.
  await row.click();
  await settled(page, "c1");
  await views(page).getByRole("tab", { name: "Video" }).click();
  await expect(page).toHaveURL(atPath("start-here/"));
  await views(page).getByRole("tab", { name: "Slides" }).click();
  await settled(page, "c1");
  await views(page).getByRole("tab", { name: "Video" }).click();
  await expect(page).toHaveURL(atPath("start-here/"));
  await page.goBack();
  await settled(page, "c1");
  await expect(page).toHaveURL(atPath("start-here/slides/"));
  await page.goBack();
  await expect(page).toHaveURL(atPath("start-here/"));
});

/** Opens the article of start-here in a window of `size`, scrolls it by `by` px with the wheel
 * over `over`, and checks that the page moved, then that Back from the player gives the article
 * back at its scroll. The click on "Video" must not scroll the page first, or Back gives that
 * scroll back: it is a click event on the link, not Playwright's click, whose retry after an
 * "element is not stable" check scrolls the link into view with a forced alignment (it moved the
 * page 96 px in Firefox, and the article then came back at that place). */
async function backKeepsScroll(
  page: Page,
  size: { width: number; height: number },
  over: (page: Page) => Locator,
  by: number,
): Promise<void> {
  await page.setViewportSize(size);
  await page.goto("start-here/article/");
  await articleReady(page);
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
  const video = views(page).getByRole("tab", { name: "Video" });
  await video.dispatchEvent("click");
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/`);
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/article/`);
  await expect.poll(top).toBe(scrolled);
}

test("Back to the article gives it back at its scroll", async ({ page }) => {
  // A short desktop window: the links of the views are below the article, and stay in view.
  await backKeepsScroll(page, { width: 1280, height: 500 }, (p) => p.getByRole("heading", { level: 1 }), 354);
});

test("on a phone, a wheel over the chapter list of the article scrolls the page, and Back gives that scroll back", async ({
  page,
}) => {
  // The side column is above the article: its chapter list is a part of the page, not a box with
  // its own scroll that keeps the wheel. A short scroll keeps the links of the views in view.
  const button = page.locator(".side .chapters-button");
  await backKeepsScroll(page, { width: 390, height: 500 }, () => button, 40);
  await button.click();
  const list = page.locator(".side").getByRole("navigation", { name: "Chapters" });
  await list.hover();
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 60);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 30);
});

test("a paragraph of the article shows its text first, its still below the text, and the text does not move when the still is painted (#1265)", async ({
  page,
}) => {
  await page.goto("start-here/article/");
  await articleReady(page);
  await page.getByRole("button", { name: "1. A dot appears" }).click();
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

/** Waits until the slide `id` is settled (painted live on the canvas). */
const settled = async (page: Page, id: string): Promise<void> => {
  await waitForPage(
    page,
    (want) => document.querySelector("section.slides")?.getAttribute("data-settled") === want,
    id,
  );
};

const slides = (page: Page) => page.locator("section.slides");

/** Opens the slides of start-here, then its slide `id` with its dot. The event goes to the dot also
 * when a phone hides it. */
const openSlide = async (page: Page, id: string): Promise<void> => {
  await page.goto("start-here/slides/");
  await settled(page, "c0");
  await slides(page).locator(`.slide-dot[data-slide="${id}"]`).dispatchEvent("click");
  await settled(page, id);
};

/** The centre line of a box. */
const centreOf = (box: { y: number; height: number }): number => box.y + box.height / 2;

test("the slides of a video: the slide of a paragraph has its text as the name of the canvas, with progress dots and no player control", async ({
  page,
}) => {
  await openSlide(page, "c1p1");
  await expect(page).toHaveTitle("Start Here · Slides");
  await expect(slides(page)).toHaveAttribute("data-slide", "c1p1");
  const canvas = slides(page).locator("canvas");
  await expect(canvas).toHaveAttribute("aria-label", "A dot appears.");
  await expect(canvas).toHaveAttribute("aria-describedby", "slide-alt");
  await expect(slides(page).locator("#slide-alt")).toHaveText("a gold dot fades in at the centre");
  // No count and no "Play this paragraph in the video" link: the dots show the place.
  await expect(slides(page).locator(".count")).toHaveCount(0);
  await expect(slides(page).getByText(/Play this paragraph in the video|Play this chapter in the video/)).toHaveCount(
    0,
  );
  // One dot for each slide, grouped by chapter; each dot is named for its slide. This is the
  // last slide, so the dots before it are "before" and its own dot is "current".
  const dots = slides(page).locator(".slide-dot");
  await expect(dots).toHaveCount(3);
  await expect(slides(page).locator(".slide-dots-group")).toHaveCount(2);
  await expect(slides(page).locator(".slide-dots-group").nth(0)).toHaveAttribute("data-chapter", "0");
  await expect(slides(page).locator(".slide-dots-group").nth(1)).toHaveAttribute("data-chapter", "1");
  await expect(dots.nth(0)).toHaveAttribute("data-slide", "c0");
  await expect(dots.nth(0)).toHaveAttribute("data-state", "before");
  await expect(dots.nth(1)).toHaveAttribute("data-slide", "c1");
  await expect(dots.nth(1)).toHaveAttribute("data-state", "before");
  await expect(dots.nth(2)).toHaveAttribute("data-slide", "c1p1");
  await expect(dots.nth(2)).toHaveAttribute("data-state", "current");
  await expect(dots.nth(2)).toHaveAttribute("aria-current", "true");
  await expect(slides(page).getByRole("button", { name: "A dot appears.", exact: true })).toHaveAttribute(
    "data-state",
    "current",
  );
  // The player is hidden and paused; none of its controls show. The carousel's own do.
  await expect(page.locator("main > .player")).toBeHidden();
  await expect(slides(page).getByRole("button", { name: "Play" })).toHaveCount(0);
  await expect(slides(page).getByRole("button", { name: "Previous slide" })).toBeVisible();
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
      // The frame has round corners of 12 px: the light page shows in them, not the picture. Each
      // other pixel counts.
      const inCorner = (x: number, y: number): boolean =>
        Math.min(x, copy.width - 1 - x) < 12 && Math.min(y, copy.height - 1 - y) < 12;
      // Two pixels in from every edge: the screenshot carries the canvas's own border there.
      for (let y = 2; y < copy.height - 2; y++) {
        for (let x = 2; x < copy.width - 2; x++) {
          if (inCorner(x, y)) continue;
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

test("the slides: Previous, the keys, Home and the progress dots move between slides with the same URL (Back leaves the slides)", async ({
  page,
}) => {
  await page.goto("start-here/");
  await expect(page.locator("main > .player")).toBeVisible();
  await views(page).getByRole("tab", { name: "Slides" }).click();
  await settled(page, "c0");
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/slides/`);
  await slides(page).getByRole("button", { name: "Next slide" }).click();
  await settled(page, "c1");
  await expect(page).toHaveURL(atPath("start-here/slides/"));
  // Right and Left step with no other click, the focus still being where the click on Next
  // left it (#1355).
  await page.keyboard.press("ArrowRight");
  await settled(page, "c1p1");
  await expect(page).toHaveURL(atPath("start-here/slides/"));
  await page.keyboard.press("ArrowLeft");
  await settled(page, "c1");
  // Home and End walk the slides too.
  await page.keyboard.press("Home");
  await settled(page, "c0");
  await page.keyboard.press("End");
  await settled(page, "c1p1");
  // A click on a dot goes to its slide, like the keys and Next. On this last
  // slide the round next control stays the Next button, disabled (#1348): the slides never
  // go on to the next video (start-here is not the last video: next-steps follows it), and
  // the slides section has no link to the next video's slides. (The playlist box of the side
  // column still links there, as in the article: that is how the viewer chooses another video.)
  await expect(slides(page).getByRole("button", { name: "Next slide" })).toBeVisible();
  await expect(slides(page).getByRole("button", { name: "Next slide" })).toBeDisabled();
  await expect(slides(page).locator(".next-video")).toHaveCount(0);
  await expect(slides(page).locator(`a[href$="${BASE_PATH}next-steps/slides/"]`)).toHaveCount(0);
  // Right here does nothing either: the slide stays the last one.
  await page.keyboard.press("ArrowRight");
  await expect(slides(page)).toHaveAttribute("data-slide", "c1p1");
  await expect(page).toHaveURL(atPath("start-here/slides/"));
  await slides(page).getByRole("button", { name: "A dot appears", exact: true }).click();
  await settled(page, "c1");
  await expect(page).toHaveURL(atPath("start-here/slides/"));
  await expect(slides(page).getByRole("button", { name: "Next slide" })).toBeVisible();
  await slides(page).getByRole("button", { name: "A dot appears.", exact: true }).click();
  await settled(page, "c1p1");
  await expect(page).toHaveURL(atPath("start-here/slides/"));
  // Back leaves the slides: the view link pushed one entry, and the slide moves
  // (Next, the keys, the dots) added no entry.
  await page.goBack();
  await expect(page).toHaveURL(atPath("start-here/"));
});

test("the slides: the keys move them at once after a click or Enter on the tab, and the tabs keep their arrow keys (#3329)", async ({
  page,
}) => {
  await page.goto("start-here/");
  await expect(page.locator("main > .player")).toBeVisible();
  const tab = (name: string): Locator => views(page).getByRole("tab", { name });
  await tab("Slides").click();
  await settled(page, "c0");
  await expect(slides(page)).toBeFocused();
  for (const [key, slide] of [
    ["ArrowRight", "c1"],
    ["ArrowLeft", "c0"],
    ["End", "c1p1"],
    ["Home", "c0"],
  ] as const) {
    await page.keyboard.press(key);
    await settled(page, slide);
  }
  // No focus ring shows around the slides.
  await expect(slides(page)).toHaveCSS("outline-style", "none");
  // On a tab the arrow keys move between the tabs, and the slide stays. Enter on the tab gives the keys to the slides.
  await tab("Video").click();
  await expect(page.locator("main > .player")).toBeVisible();
  await tab("Video").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(tab("Slides")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(slides(page)).toBeFocused();
  await settled(page, "c0");
  await page.keyboard.press("ArrowRight");
  await settled(page, "c1");
  await tab("Slides").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("Markdown")).toBeFocused();
  await expect(slides(page)).toHaveAttribute("data-slide", "c1");
  // Home and End work with the focus on a button of the slides.
  const next = slides(page).getByRole("button", { name: "Next slide" });
  await next.focus();
  await page.keyboard.press("Home");
  await settled(page, "c0");
  await expect(next).toBeFocused();
  await page.keyboard.press("End");
  await settled(page, "c1p1");
});

test("the slides on a phone: a swipe moves between slides, the buttons are 44 px, and at 360 px the canvas fits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSlide(page, "c1p1");
  for (const control of [".previous-slide", ".next-slide"]) {
    const box = await slides(page).locator(control).boundingBox();
    expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  }
  // On a phone only the current chapter's dots show (chapter 1: its card and its one
  // paragraph), flanked by the previous chapter's number on the left. There is no chapter
  // after this one, so no number shows on the right.
  await expect(slides(page).locator(".slide-dot:visible")).toHaveCount(2);
  await expect(slides(page).locator(".slide-dot[data-slide='c0']")).toBeHidden();
  await expect(slides(page).locator(".slide-chapter-before")).toBeVisible();
  await expect(slides(page).locator(".slide-chapter-before")).toHaveText("0");
  await expect(slides(page).locator(".slide-chapter-after")).toHaveCount(0);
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

test("the slides controls are one row under the frame at the wide, medium and phone widths, and Next is never in the side column", async ({
  page,
}) => {
  for (const size of [
    { width: 1280, height: 800 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await openSlide(page, "c1");
    const frame = await slides(page).locator(".slides-frame").boundingBox();
    const controls = await slides(page).locator(".slides-controls").boundingBox();
    const previous = await slides(page).getByRole("button", { name: "Previous slide" }).boundingBox();
    const dots = await slides(page).locator(".slide-dots").boundingBox();
    const nextControl = await slides(page).locator(".next-slide").boundingBox();
    expect(frame).not.toBeNull();
    expect(previous).not.toBeNull();
    expect(dots).not.toBeNull();
    expect(nextControl).not.toBeNull();
    if (!frame || !previous || !dots || !nextControl || !controls) throw new Error("a slide control has no box");
    // One row: Previous, the dots and Next share a centre line, in that order, and the row
    // is under the frame, as wide as the frame.
    expect(Math.abs(centreOf(previous) - centreOf(nextControl))).toBeLessThanOrEqual(1);
    expect(Math.abs(centreOf(dots) - centreOf(nextControl))).toBeLessThanOrEqual(1);
    expect(previous.x).toBeLessThan(dots.x);
    expect(dots.x + dots.width).toBeLessThanOrEqual(nextControl.x + 1);
    expect(controls.y).toBeGreaterThanOrEqual(frame.y + frame.height - 1);
    expect(Math.abs(controls.x - frame.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(controls.width - frame.width)).toBeLessThanOrEqual(2);
    // Next ends at the frame's right edge: it is under the frame, not in the side column
    // (in the wide layout the side column is the 360 px at the right of the viewport). On a phone the
    // frame has no space beside it, and the row has 16 px.
    const beside = size.width < 600 ? 16 : 0;
    expect(Math.abs(nextControl.x + nextControl.width + beside - (frame.x + frame.width))).toBeLessThanOrEqual(2);
    if (size.width >= 1100) {
      expect(nextControl.x + nextControl.width).toBeLessThanOrEqual(size.width - 360 + 2);
    }
    // The dots after the current slide are grey and the one before is in the accent: the
    // current dot is the larger mark. (Computed colours, not pixels of the canvas.)
    const colours = await page.evaluate(
      (ids) => {
        const marks: Record<string, { color: string; width: number } | null | undefined> = {};
        for (const slide of ids) {
          const dot = document.querySelector(`.slide-dot[data-slide="${slide}"] > span`);
          marks[slide] =
            dot instanceof HTMLElement
              ? { color: getComputedStyle(dot).backgroundColor, width: dot.getBoundingClientRect().width }
              : null;
        }
        return marks;
      },
      ["c0", "c1", "c1p1"],
    );
    expect(colours["c0"]?.color).toBe(colours["c1"]?.color);
    expect(colours["c1p1"]?.color).not.toBe(colours["c1"]?.color);
    expect(colours["c1"]?.width ?? 0).toBeGreaterThan(colours["c0"]?.width ?? 0);
  }
});

test("the slides target moves at the click (#1324): the dot changes in the click's own frame, and two clicks land exactly two slides ahead", async ({
  page,
}) => {
  await page.goto("start-here/slides/");
  await settled(page, "c0");
  // Each click's target is read in the next frame after the click — the frame in which the
  // viewer sees the new dot — whether or not the chapter has painted by then (the paint
  // itself is checked by `settled` below): the target moved at the click, from the target
  // ref, so the second click lands exactly one more slide ahead.
  const seen = await page.evaluate(async () => {
    const section = document.querySelector("section.slides");
    const next = section?.querySelector<HTMLButtonElement>(".next-slide");
    if (!section || !next) return { first: "", second: "" };
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
    const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    next.click();
    await frame();
    const first = section.getAttribute("data-slide") ?? "";
    next.click();
    await frame();
    const second = section.getAttribute("data-slide") ?? "";
    return { first, second };
  });
  expect(seen.first).toBe("c1");
  expect(seen.second).toBe("c1p1");
  await settled(page, "c1p1");
  await expect(slides(page).locator(".slide-dot[data-state='current']")).toHaveAttribute("data-slide", "c1p1");
  // One click from the title slide lands exactly one slide ahead.
  await slides(page).locator(".slide-dot[data-slide='c0']").click();
  await settled(page, "c0");
  const one = await page.evaluate(async () => {
    const section = document.querySelector("section.slides");
    section?.querySelector<HTMLButtonElement>(".next-slide")?.click();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    return section?.getAttribute("data-slide") ?? "";
  });
  expect(one).toBe("c1");
  await settled(page, "c1");
  await expect(slides(page).locator(".slide-dot[data-state='current']")).toHaveAttribute("data-slide", "c1");
});

test("stepping into a chapter whose bytes are in the paint worker shows no loading indicator (#1324)", async ({
  page,
}) => {
  await page.goto("start-here/slides/");
  await settled(page, "c0");
  // Settling the title slide asked for chapter 1 ahead of time (that ask is checked in
  // slides.dom.test.ts, where the test holds the scene of a chapter; here
  // the scene loads in its own time, so the step into it and back puts
  // its bytes in the paint worker first). Record every text the indicator shows from the
  // next step on, in the busy element's own dataset.
  await slides(page).getByRole("button", { name: "Next slide" }).click();
  await settled(page, "c1");
  await slides(page).getByRole("button", { name: "Previous slide" }).click();
  await settled(page, "c0");
  await page.evaluate(() => {
    const busy = document.querySelector<HTMLElement>(".slides-frame .busy");
    if (!busy) return;
    new MutationObserver(() => {
      busy.dataset["seen"] = `${busy.dataset["seen"] ?? ""}|${busy.textContent ?? ""}`;
    }).observe(busy, { characterData: true, childList: true, subtree: true });
  });
  await slides(page).getByRole("button", { name: "Next slide" }).click();
  await settled(page, "c1");
  const seen = await page.evaluate(
    () => document.querySelector<HTMLElement>(".slides-frame .busy")?.dataset["seen"] ?? "",
  );
  expect(seen.split("|")).not.toContain("Loading chapter 1…");
  await expect(slides(page).locator(".slides-frame .busy")).toBeHidden();
  await expect(slides(page).locator(".slides-frame")).not.toHaveAttribute("aria-busy", "true");
});

test("toggling the views away and back while its chapter is still drawing (#1386): no error screen, and the slide paints on the new page", async ({
  page,
}) => {
  // The page keeps its question for the slides of a chapter until `askSlides()`. The title card
  // draws in less than 50 ms, so without this the test can miss the time while it draws.
  await page.addInitScript(() => {
    const held: (() => void)[] = [];
    let open = false;
    Object.defineProperty(window, "askSlides", {
      value: () => {
        open = true;
        for (const send of held.splice(0)) send();
      },
    });
    const post: unknown = Reflect.get(MessagePort.prototype, "postMessage");
    if (typeof post !== "function") return;
    Object.defineProperty(MessagePort.prototype, "postMessage", {
      value: function postMessage(this: MessagePort, message: unknown, transfer: unknown) {
        const send = (): void => {
          Reflect.apply(post, this, [message, transfer]);
        };
        const asks = typeof message === "object" && message != null && Reflect.get(message, "kind") === "slides";
        if (asks && !open) held.push(send);
        else send();
      },
    });
  });
  await page.goto("start-here/slides/");
  // The slides page shows while its chapter draws (`aria-busy` on the frame, nothing
  // settled yet): in that window, toggle away to the video, let the chapter draw, and go back to
  // the slides. The first page unmounts with its paint still in flight; the second mounts fresh, gives its
  // canvas, and paints. Before the fix the unmounted page's `show` reached the render
  // worker ahead of the new page's canvas and took the app to the error screen ("the slide
  // canvas is not given yet").
  await waitForPage(
    page,
    () =>
      document.querySelector("section.slides") != null &&
      document.querySelector(".slides-frame")?.getAttribute("aria-busy") === "true",
    undefined,
  );
  const clickView = async (ending: string): Promise<void> => {
    await page.evaluate((hrefEnding) => {
      document.querySelector<HTMLAnchorElement>(`.views a[href$="${hrefEnding}"]`)?.click();
    }, ending);
  };
  await clickView("start-here/");
  await expect(page.locator("main")).toHaveAttribute("data-view", "video");
  await page.evaluate(() => {
    const ask: unknown = Reflect.get(window, "askSlides");
    if (typeof ask === "function") Reflect.apply(ask, window, []);
  });
  await clickView("start-here/slides/");
  await settled(page, "c0");
  await expect(page.locator(".crash")).toHaveCount(0);
  await expect(slides(page).locator("canvas")).toBeVisible();
  // And once more, settled this time: away to the article and back, the new page gives its
  // (new) canvas to the same render worker and paints again.
  await views(page).getByRole("tab", { name: "Article" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-view", "article");
  await views(page).getByRole("tab", { name: "Slides" }).click();
  await settled(page, "c0");
  await expect(page.locator(".crash")).toHaveCount(0);
  await expect(slides(page).locator("canvas")).toBeVisible();
});

test("walking across a chapter boundary moves no chapter bytes over the page's thread (#1324)", async ({ page }) => {
  // The binary bytes of every message that the page's thread posts to a worker or a port, or
  // gets from one: the byteLength of each ArrayBuffer and view in the message and in its transfer
  // list. A chapter's scene stays in the paint worker: the page posts and gets only small messages, so a
  // walk across a chapter boundary moves no bytes over its thread. Bytes do not stretch with the
  // load of the machine, as a time does. The swap of the voice (fake-voice.ts) makes `Worker` of
  // the window fixed, so the incoming messages are counted on the prototypes of the receivers.
  await page.addInitScript(() => {
    const tally = { counting: false, bytes: 0, messages: [] as string[] };
    Object.defineProperty(window, "aulaBytes", { value: tally });
    const bytesOf = (value: unknown, seen: Set<unknown>): number => {
      if (value == null || typeof value !== "object" || seen.has(value)) return 0;
      seen.add(value);
      if (value instanceof ArrayBuffer) return value.byteLength;
      if (typeof SharedArrayBuffer !== "undefined" && value instanceof SharedArrayBuffer) return value.byteLength;
      if (ArrayBuffer.isView(value)) return value.byteLength;
      if (value instanceof Map) return bytesOf([...value.keys(), ...value.values()], seen);
      if (value instanceof Set) return bytesOf([...value], seen);
      return Object.values(value).reduce((sum: number, inner) => sum + bytesOf(inner, seen), 0);
    };
    const count = (direction: string, message: unknown, transfer: unknown): void => {
      if (!tally.counting) return;
      const seen = new Set<unknown>();
      const bytes = bytesOf(message, seen) + bytesOf(transfer, seen);
      if (bytes === 0) return;
      tally.bytes += bytes;
      const kind =
        typeof message === "object" && message != null ? String(Reflect.get(message, "kind")) : typeof message;
      tally.messages.push(`${direction} ${kind}: ${String(bytes)} B`);
    };
    const seenEvents = new WeakSet<Event>();
    const incoming = (event: Event): void => {
      if (seenEvents.has(event) || !(event instanceof MessageEvent)) return;
      seenEvents.add(event);
      count("in", event.data, null);
    };
    for (const target of [Worker.prototype, MessagePort.prototype]) {
      const post: unknown = Reflect.get(target, "postMessage");
      if (typeof post !== "function") continue;
      Object.defineProperty(target, "postMessage", {
        value: function postMessage(this: Worker | MessagePort, message: unknown, transfer: unknown) {
          count("out", message, transfer);
          Reflect.apply(post, this, [message, transfer]);
        },
      });
      const add: unknown = Reflect.get(EventTarget.prototype, "addEventListener");
      if (typeof add !== "function") continue;
      Object.defineProperty(target, "addEventListener", {
        value: function addEventListener(
          this: EventTarget,
          type: string,
          listener: EventListenerOrEventListenerObject | null | undefined,
          options: boolean | AddEventListenerOptions | null | undefined,
        ) {
          if (type === "message") Reflect.apply(add, this, [type, incoming, options]);
          Reflect.apply(add, this, [type, listener, options]);
        },
      });
      const handler = Object.getOwnPropertyDescriptor(target, "onmessage");
      const setHandler: unknown = handler == null ? null : Reflect.get(handler, "set");
      if (handler && typeof setHandler === "function")
        Object.defineProperty(target, "onmessage", {
          ...handler,
          set(this: EventTarget, listener: ((event: MessageEvent) => void) | null | undefined) {
            Reflect.apply(setHandler, this, [
              listener == null
                ? null
                : (event: MessageEvent) => {
                    incoming(event);
                    listener.call(this, event);
                  },
            ]);
          },
        });
    }
  });
  await page.goto("start-here/slides/");
  await settled(page, "c0");
  // The count starts once the sound is made: before, the hidden player takes the
  // sound as it comes, so the video plays at once. The walk measures the
  // slides' own path.
  await expect(page.locator("main")).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await page.evaluate(() => {
    Reflect.set(Reflect.get(window, "aulaBytes"), "counting", true);
  });
  // Across the boundary and back, by the buttons and the keys.
  await slides(page).getByRole("button", { name: "Next slide" }).click();
  await settled(page, "c1");
  await slides(page).getByRole("button", { name: "Next slide" }).click();
  await settled(page, "c1p1");
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  await page.keyboard.press("Home");
  await settled(page, "c0");
  await page.keyboard.press("End");
  await settled(page, "c1p1");
  const moved = await page.evaluate(() => {
    const tally: { counting: boolean; bytes: number; messages: string[] } = Reflect.get(window, "aulaBytes");
    tally.counting = false;
    return { bytes: tally.bytes, messages: tally.messages };
  });
  expect(moved).toEqual({ bytes: 0, messages: [] });
});

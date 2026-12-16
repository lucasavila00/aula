import { expect, test } from "@playwright/test";
import { press } from "../controls.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The pages of the list of a library (#1642), on the site that `aula site` made of fixtures/ (an
// AulaLibrary, see sites.ts): the page of a series at `<site>/<series>/`, and the link "All
// videos" of the player back to the landing page. A page of the list hides the player and builds
// no video. shared.spec.ts checks the landing page on `aula web`, and routes.spec.ts the page of a
// root series. A fake narrator speaks silence at once (fast-narrator.ts).

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 50);
});

// The thumbnails of the landing page come from their own files (ADR 16): the page imports the
// thumbnail module of each video, and never the code of the videos. The thumbnails of the first
// screen show together because of how they are made, which the test checks in place of a clock:
// their modules are asked for together, before the first thumbnail shows (up to the asks in
// flight of stills.ts), and each is one bitmap of the render task, painted on one canvas, with no
// PNG. The clock is only a loose guard, against a queue that makes them one after the other.
test("the landing page draws its thumbnails from their own files, together, with no download of the code of the videos", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the times are of Chromium");
  /** The requests of the page and the first show of each thumbnail, in their order. */
  const events: ({ request: string } | { shown: string })[] = [];
  page.context().on("request", (request) => {
    events.push({ request: new URL(request.url()).pathname });
  });
  await page.exposeFunction("thumbnailShown", (video: string) => {
    events.push({ shown: video });
  });
  // Each canvas that a thumbnail adds, by its video, the time of the frame that first shows it,
  // and the blob URLs of the page.
  await page.addInitScript(() => {
    const canvases: Record<string, number> = {};
    const shown: Record<string, number> = {};
    const blobs = { count: 0 };
    Reflect.set(window, "thumbnails", { canvases, shown, blobs });
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (object) => {
      blobs.count += 1;
      return create(object);
    };
    new MutationObserver((changes) => {
      for (const change of changes)
        for (const added of change.addedNodes) {
          if (!(added instanceof HTMLCanvasElement)) continue;
          const video = added.closest(".thumbnail")?.getAttribute("data-video");
          if (video == null) continue;
          canvases[video] = (canvases[video] ?? 0) + 1;
          if (!(video in shown)) {
            const call: unknown = Reflect.get(window, "thumbnailShown");
            if (typeof call === "function") call(video);
            requestAnimationFrame((time) => {
              shown[video] ??= time;
            });
          }
        }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("");
  const landing = page.locator(".landing");
  await expect(landing.locator(".thumbnail canvas").first()).toBeVisible({ timeout: 30_000 });
  // The thumbnails of the first screen: the boxes that show in the viewport (a row of a series
  // scrolls, and clips the boxes past its end).
  const firstScreen = await landing.locator(".thumbnail").evaluateAll(
    (boxes) =>
      new Promise<string[]>((resolve) => {
        const observer = new IntersectionObserver((entries) => {
          observer.disconnect();
          resolve(
            entries
              .filter((entry) => entry.isIntersecting)
              .map((entry) => entry.target.getAttribute("data-video") ?? ""),
          );
        });
        for (const box of boxes) observer.observe(box);
      }),
  );
  expect(firstScreen.length).toBeGreaterThan(1);
  interface Thumbnails {
    canvases: Record<string, number>;
    shown: Record<string, number>;
    blobs: { count: number };
  }
  const state = (): Promise<Thumbnails> => page.evaluate((): Thumbnails => Reflect.get(window, "thumbnails"));
  await expect
    .poll(
      async () => {
        const { shown } = await state();
        return firstScreen.filter((id) => !(id in shown));
      },
      { timeout: 30_000 },
    )
    .toEqual([]);
  const { canvases, shown, blobs } = await state();
  // One paint for each thumbnail: one canvas each, never made again; a bitmap, with no PNG blob.
  for (const id of firstScreen) expect(canvases[id], id).toBe(1);
  expect(blobs.count).toBe(0);
  await expect(landing.locator(".thumbnail img")).toHaveCount(0);
  const sizes = await landing
    .locator(".thumbnail canvas")
    .evaluateAll((all) => all.map((canvas) => (canvas instanceof HTMLCanvasElement ? canvas.width : 0)));
  expect(new Set(sizes)).toEqual(new Set([640]));
  // The modules of the thumbnails, which the site bundle names: the page asks for them together,
  // before the first thumbnail shows. It never asks for the entry file of the code.
  const requests = events.flatMap((event) => ("request" in event ? [event.request] : []));
  const bundle = requests.find((path) => /\/bundle-[0-9a-f]+\.json$/.test(path));
  if (bundle == null) throw new Error("the page asked for no site bundle");
  const json: unknown = await (await page.request.get(bundle)).json();
  const right = Object(Reflect.get(Object(json), "right"));
  const code: unknown = Reflect.get(right, "code");
  if (typeof code !== "string") throw new Error("the site bundle names no code");
  const files = Object.values(Object(Reflect.get(right, "thumbnails"))).map((thumbnail) =>
    String(Reflect.get(Object(thumbnail), "file")),
  );
  const isThumbnail = (path: string): boolean => files.some((file) => path.endsWith(`/${file}`));
  const firstShown = events.findIndex((event) => "shown" in event);
  const before = events.slice(0, firstShown).flatMap((event) => ("request" in event ? [event.request] : []));
  expect(before.filter(isThumbnail).length).toBeGreaterThanOrEqual(Math.min(8, firstScreen.length));
  expect(requests.filter((path) => path.endsWith(`/${code}`))).toEqual([]);
  // The loose guard: the thumbnails of the first screen show within a second of the first.
  const first = Math.min(...firstScreen.map((id) => shown[id] ?? Infinity));
  for (const id of firstScreen) expect((shown[id] ?? Infinity) - first, id).toBeLessThanOrEqual(1000);
});

/** The videos of the series "Basics" of fixtures/index.ts, in its order. */
const BASICS = ["bank-funding-and-solvency", "equity-formula", "first-video", "first-video-draft", "light-theme"];

test("the page of a series: a trail to the landing page, its thumbnails, its title and counts, Play, the numbered list of its videos, and a link to the next series", async ({
  page,
}) => {
  await page.goto("basics/");
  const series = page.locator(".series-page");
  await expect(series.getByRole("heading", { level: 1 })).toHaveText("Basics");
  await expect(page).toHaveTitle("Basics");
  await expect(page.locator("main")).toHaveAttribute("data-view", "list");
  await expect(page.locator("main > .player")).toBeHidden();
  const trail = series.locator(".trail");
  await expect(trail.getByRole("link")).toHaveText("Aula fixtures");
  await expect(trail.locator("[aria-current=page]")).toHaveText("Basics");
  await expect(series.locator(".counts")).toHaveText("5 videos · 9 chapters");
  await expect(series).toContainText(
    "Whole videos with the kit: a first video, a formula and a bank, and a light theme.",
  );
  await test.step("the thumbnails of its first four videos, drawn in the page", async () => {
    const thumbnails = series.locator(".mosaic .thumbnail");
    await expect(thumbnails).toHaveCount(4);
    await expect(thumbnails.first()).toHaveAttribute("data-video", "bank-funding-and-solvency");
    const picture = thumbnails.first().locator("img");
    await expect(picture).toHaveAttribute("src", /^blob:/, { timeout: 30_000 });
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1280);
  });
  await test.step("the list: a row for each video, with its number, its title and its count of chapters", async () => {
    const items = series.locator("ol.videos .item");
    await expect(items).toHaveCount(BASICS.length);
    for (const [index, id] of BASICS.entries()) await expect(items.nth(index)).toHaveAttribute("data-id", id);
    await expect(items.first().locator(".number")).toHaveText("1.");
    await expect(items.first().locator(".title")).toHaveText("Bank Funding and Solvency");
    await expect(items.first()).toContainText("5 chapters");
  });
  await test.step("Next series opens the page of the next series; Back returns", async () => {
    const next = series.locator(".next-series");
    await expect(next).toContainText("Short");
    await expect(next).toContainText("2 videos");
    await next.click();
    await expect(page).toHaveURL((url) => url.pathname === "/short/");
    await expect(page.locator(".series-page h1")).toHaveText("Short");
    await expect(page.locator(".series-page .next-series")).toContainText("Layouts and clips");
    await page.goBack();
    await expect(page).toHaveURL((url) => url.pathname === "/basics/");
    await expect(page.locator(".series-page h1")).toHaveText("Basics");
  });
  await test.step("Play plays the first video of the series at its URL; its playlist box has only the series", async () => {
    await page.locator(".series-page .play").click();
    await expect(page).toHaveURL((url) => url.pathname === "/bank-funding-and-solvency/");
    await expect(page.locator("main")).toHaveAttribute("data-view", "video");
    await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await expect(page.locator(".playlist .series-name")).toHaveText("Basics");
    await expect(page.locator(".playlist .video-meta")).toHaveText("Video 1 of 5");
  });
});

test("the link All videos of the player opens the landing page with no load of the page, and pauses the player; Back shows the player again", async ({
  page,
}) => {
  await page.goto("equity-formula/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await press(main.locator("button.play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "document") documents.push(request.url());
  });
  const all = page.locator(".all-videos");
  await expect(all).toHaveText("All videos");
  await all.click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(page.locator(".landing h1")).toHaveText("Aula fixtures");
  await expect(page).toHaveTitle("Aula fixtures");
  await expect(main).toHaveAttribute("data-view", "list");
  await expect(main.locator("> .player")).toBeHidden();
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === "/equity-formula/");
  await expect(main.locator("> .player")).toBeVisible();
  await expect(page.locator(".video-title")).toHaveText(/Equity Formula$/);
  expect(documents).toEqual([]);
});

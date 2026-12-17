import { expect, type Page, test } from "@playwright/test";
import { G2P_FILES } from "aula-engine";
import { press } from "../controls.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { isSiteWeights } from "../hosts.ts";

// The pages of the list of a library (#1642), on the site that `aula site` made of fixtures/ (an
// AulaLibrary, see sites.ts): the page of a series at `<site>/<series>/`, and the link "All
// videos" of the player back to the landing page. A page of the list hides the player and builds
// no video. shared.spec.ts checks the landing page on `aula web`, and routes.spec.ts the page of a
// root series. Only a page that plays a video downloads the voice. A fake narrator speaks silence
// at once (fast-narrator.ts).

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 50);
});

/** The text of the code file at `path`. The bundler names the file of an `import()` by a hash
 * only, so a test tells a file by what it holds: a chapter file calls `AulaChapter`, the file of a
 * thumbnail module calls `AulaThumbnail`. */
async function codeText(page: Page, path: string): Promise<string> {
  return await (await page.request.get(path)).text();
}
const isChapter = (text: string): boolean => /\bAulaChapter\d*\(/.test(text);
const isThumbnail = (text: string): boolean => /\bAulaThumbnail\d*\(/.test(text);

/** The modules of the tree in the code file at `path`, from its source map. */
async function modulesIn(page: Page, path: string): Promise<string[]> {
  const map: unknown = await (await page.request.get(`${path}.map`)).json();
  const sources: unknown = Reflect.get(Object(map), "sources");
  if (!Array.isArray(sources)) return [];
  return sources.flatMap((source) =>
    typeof source === "string" && source.startsWith("tree:") ? [source.slice(5)] : [],
  );
}

/** The paths of the code files that the page asked for among `requests`, and that its workers
 * imported. The build worker imports the code, and WebKit does not report the requests of a
 * worker to Playwright: the resource entries of each worker have them in every browser. */
async function codeFiles(page: Page, requests: readonly string[]): Promise<string[]> {
  const asked = [...requests];
  for (const worker of page.workers()) {
    const names = await worker.evaluate(() => self.performance.getEntriesByType("resource").map((entry) => entry.name));
    asked.push(...names.map((name) => new URL(name).pathname));
  }
  return [...new Set(asked.filter((path) => path.startsWith("/code/") && path.endsWith(".js")))];
}

/** The path of the entry file of the code (`code/<name>-<hash>.js`), from the site bundle that the
 * page asked for among `requests`. */
async function codeOf(page: Page, requests: readonly string[]): Promise<string> {
  const bundle = requests.find((path) => /\/bundle-[0-9a-f]+\.json$/.test(path));
  if (bundle == null) throw new Error("the page asked for no site bundle");
  const json: unknown = await (await page.request.get(bundle)).json();
  const code: unknown = Reflect.get(Object(Reflect.get(Object(json), "right")), "code");
  if (typeof code !== "string") throw new Error("the site bundle names no code");
  return code;
}

// The page imports the entry file of the code and calls the thunk of each thumbnail (ADR 16): the
// bundler split the code at each `import()`, so the page loads the thumbnail files and the chunks
// that they share, and no chapter file. The thumbnails of the first screen show together because
// of how they are made, which the test checks in place of a clock: their modules are asked for
// together, before the first thumbnail shows (up to the asks in flight of stills.ts), and each is
// one bitmap of the render task, painted on one canvas, with no PNG. The clock is only a loose
// guard, against a queue that makes them one after the other.
test("the landing page draws its thumbnails from the entry and the thumbnail files, together, with no chapter file", async ({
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
  // The page imports the entry file and the thumbnail files, together, before the first thumbnail
  // shows. No file of the code that it loads is a chapter file.
  const requests = events.flatMap((event) => ("request" in event ? [event.request] : []));
  const code = await codeOf(page, requests);
  const loaded = await codeFiles(page, requests);
  expect(loaded).toContain(`/${code}`);
  const texts = new Map(await Promise.all(loaded.map(async (path) => [path, await codeText(page, path)] as const)));
  expect(loaded.filter((path) => isChapter(texts.get(path) ?? ""))).toEqual([]);
  const firstShown = events.findIndex((event) => "shown" in event);
  const before = events.slice(0, firstShown).flatMap((event) => ("request" in event ? [event.request] : []));
  const thumbnails = new Set(before.filter((path) => isThumbnail(texts.get(path) ?? "")));
  expect(thumbnails.size).toBeGreaterThanOrEqual(Math.min(8, firstScreen.length));
  // The loose guard: the thumbnails of the first screen show within a second of the first.
  const first = Math.min(...firstScreen.map((id) => shown[id] ?? Infinity));
  for (const id of firstScreen) expect((shown[id] ?? Infinity) - first, id).toBeLessThanOrEqual(1000);
});

/** Whether `path` is a G2P data file of the engine (`assets/<name>-<hash>.bin`): the lexicons,
 * the tokenizer tables and the English tagger. The page reads one when a worker first reads text. */
const isG2pFile = (path: string): boolean =>
  G2P_FILES.some((name) => new RegExp(`/assets/${name.replace(/\.bin$/, "")}-[\\w-]+\\.bin$`).test(path));

// A thumbnail needs no text: the build draws it from the entry file and the thumbnail module, with
// no read pass, no narration script and no G2P. A read pass or a script runs the chapters (their
// files) and reads the words of the language (the G2P data and its tagger, which the page reads
// for the worker): the test counts both, on the landing page and on the page of a series, after
// every thumbnail is drawn, and expects none. The fixtures are in English, whose tagger is a G2P
// data file.
test("the landing page and the page of a series draw every thumbnail with no chapter file and no G2P data", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the requests of the page are the same in each browser");
  const requests: string[] = [];
  page.context().on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  for (const [path, boxes] of [
    ["", ".landing .thumbnail"],
    ["basics/", ".series-page .mosaic .thumbnail"],
  ] as const) {
    await page.goto(path);
    const thumbnails = page.locator(boxes);
    await expect(thumbnails.first()).toBeVisible({ timeout: 30_000 });
    const count = await thumbnails.count();
    expect(count).toBeGreaterThan(1);
    for (let at = 0; at < count; at += 1) {
      const box = thumbnails.nth(at);
      await box.scrollIntoViewIfNeeded();
      await expect(box.locator("canvas"), (await box.getAttribute("data-video")) ?? "").toBeVisible({
        timeout: 30_000,
      });
    }
    const loaded = await codeFiles(page, requests);
    const chapters: string[] = [];
    for (const file of loaded) if (isChapter(await codeText(page, file))) chapters.push(file);
    expect(chapters, path).toEqual([]);
    expect(requests.filter(isG2pFile), path).toEqual([]);
  }
});

// The landing page on a warm cache (a second load): the first thumbnail paints soon after the
// site bundle comes, the time of the code of the thumbnails, of the engine's start and of one
// frame. The clock is a loose guard, against a page that waits for other work before the first
// thumbnail (a read of the videos' text, a load of the G2P data).
test("on a warm cache, the first thumbnail of the landing page paints less than 1.5 s after the site bundle comes", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the times are of Chromium");
  await page.addInitScript(() => {
    new MutationObserver((changes, observer) => {
      for (const change of changes)
        for (const added of change.addedNodes) {
          if (!(added instanceof HTMLCanvasElement) || added.closest(".thumbnail") == null) continue;
          observer.disconnect();
          requestAnimationFrame((time) => {
            Reflect.set(window, "firstThumbnail", time);
          });
          return;
        }
    }).observe(document, { childList: true, subtree: true });
  });
  const landing = page.locator(".landing .thumbnail canvas").first();
  await page.goto("");
  await expect(landing).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(landing).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "firstThumbnail"))).toBeGreaterThan(0);
  const { thumbnail, bundle } = await page.evaluate(() => ({
    thumbnail: Number(Reflect.get(window, "firstThumbnail")),
    bundle: window.performance
      .getEntriesByType("resource")
      .filter((entry) => entry instanceof PerformanceResourceTiming)
      .find((entry) => /\/bundle-[0-9a-f]+\.json$/.test(new URL(entry.name).pathname))?.responseEnd,
  }));
  expect(bundle).toBeGreaterThan(0);
  expect(thumbnail - (bundle ?? 0)).toBeLessThan(1500);
});

// The player of one video calls the thunks of its chapters (ADR 16): the page loads the chapter
// files of that video only. The source map of a chapter file names its module, in the folder of
// its video.
test("the player of one video loads the chapter files of that video only", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  await page.goto("bank-funding-and-solvency/");
  await press(page.locator("main button.play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const chapters: string[] = [];
  for (const path of await codeFiles(page, requests)) {
    if (isChapter(await codeText(page, path))) chapters.push(...(await modulesIn(page, path)));
  }
  expect(chapters.length).toBeGreaterThan(0);
  expect(chapters.filter((module) => !module.startsWith("bank-funding-and-solvency/"))).toEqual([]);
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
    const picture = thumbnails.first().locator("canvas");
    await expect(picture).toBeVisible({ timeout: 30_000 });
    expect(await picture.evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBe(640);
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

/** The requests of `page` for aula-voice's weight file. */
function weightRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (isSiteWeights(request.url())) seen.push(request.url());
  });
  return seen;
}

// aula-voice's weight file (34 MB) downloads only on a page that plays a video. The landing page
// and the page of a series do not ask for it. A move from the landing page to a video starts its
// one download, and the video plays.
test("the landing page and the page of a series do not download the voice; a move to a video downloads it one time", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the requests of the page are the same in each browser");
  const weights = weightRequests(page);
  await page.goto("basics/");
  await expect(page.locator(".series-page .mosaic .thumbnail canvas").first()).toBeVisible({ timeout: 30_000 });
  await page.goto("");
  const card = page.locator('.landing .card[data-id="equity-formula"]');
  await expect(card.locator("canvas")).toBeVisible({ timeout: 30_000 });
  expect(weights).toEqual([]);
  await card.click();
  await expect(page).toHaveURL((url) => url.pathname === "/equity-formula/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(() => weights.length).toBe(1);
});

test("the page of a video downloads the voice one time", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the requests of the page are the same in each browser");
  const weights = weightRequests(page);
  await page.goto("equity-formula/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await press(main.locator("button.play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(() => weights.length).toBe(1);
});

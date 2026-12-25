import { expect, type Page, test } from "@playwright/test";
import { press } from "../controls.ts";
import { controlledNarrator } from "../controlled-narrator.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { isG2pFile, isSiteWeights } from "../hosts.ts";
import { manifestUrl } from "../site-names.ts";

// The pages of the list of a library (#1642), on the site that `aula build` made of fixtures/ (an
// AulaLibrary, see sites.ts): the page of a playlist at `<site>/<playlist>/`, and the way
// up from a video. A page of the list hides the player and builds
// no video. landing.spec.ts checks the landing page, and routes.spec.ts the page of a
// root playlist. Only a page that plays a video downloads the voice. A fake narrator speaks silence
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
  const name = /^\/\/# sourceMappingURL=(.*)$/m.exec(await codeText(page, path))?.[1];
  if (name == null) return [];
  const map: unknown = await (await page.request.get(path.replace(/[^/]*$/, name))).json();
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
  return [...new Set(asked.filter((path) => /^\/[^/]+\/code\/.+\.js$/.test(path)))];
}

/** The path of the entry file of the code of the video `id` (`/<id>/code/<name>-<hash>.js`), from
 * the manifest of its bundle. */
async function codeOf(page: Page, id: string): Promise<string> {
  const get = (url: string): Promise<string> => codeText(page, url);
  const manifest: unknown = JSON.parse(await get(await manifestUrl(new URL(`/${id}/`, page.url()).href, get)));
  const entry: unknown = Reflect.get(Object(Reflect.get(Object(manifest), "code")), "entry");
  if (typeof entry !== "string") throw new Error(`the bundle of ${id} names no entry`);
  return `/${id}/${entry}`;
}

// The page imports the entry file of the code and calls the thunk of each thumbnail (ADR 16): the
// bundler split the code at each `import()`, so the page loads the thumbnail files and the chunks
// that they share, and no chapter file. The thumbnails of the first screen show together because
// of how they are made, which the test checks in place of a clock: their modules are asked for
// together, before the first thumbnail shows (up to the asks in flight of stills.ts), and each is
// one bitmap of the render task, painted on one canvas, with no PNG.
test("the landing page draws its thumbnails from the entry and the thumbnail files, together, with no chapter file", async ({
  page,
}) => {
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
  // The thumbnails of the first screen: the boxes that show in the viewport (a row of a playlist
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
  const { canvases, blobs } = await state();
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
  const loaded = await codeFiles(page, requests);
  for (const id of firstScreen) expect(loaded).toContain(await codeOf(page, id));
  const texts = new Map(await Promise.all(loaded.map(async (path) => [path, await codeText(page, path)] as const)));
  expect(loaded.filter((path) => isChapter(texts.get(path) ?? ""))).toEqual([]);
  const firstShown = events.findIndex((event) => "shown" in event);
  const before = events.slice(0, firstShown).flatMap((event) => ("request" in event ? [event.request] : []));
  const thumbnails = new Set(before.filter((path) => isThumbnail(texts.get(path) ?? "")));
  expect(thumbnails.size).toBeGreaterThanOrEqual(Math.min(8, firstScreen.length));
});

// A thumbnail needs no text: the build draws it from the entry file and the thumbnail module, with
// no read pass, no narration script and no G2P. A read pass or a script runs the chapters (their
// files) and reads the words of the language (the G2P, whose file the page reads
// for the worker): the test counts both, on the landing page and on the page of a playlist, after
// every thumbnail is drawn, and expects none. The fixtures are in English. MathJax loads only for the
// thumbnail of the formula video, which is not on the page of the playlist.
test("the landing page and the page of a playlist draw every thumbnail with no chapter file and no G2P", async ({
  page,
}) => {
  const requests: string[] = [];
  page.context().on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  for (const [path, boxes] of [
    ["basics/", ".playlist-page .thumbnail"],
    ["", ".landing .thumbnail"],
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
    expect(
      requests.some((one) => /tex-mathjax/i.test(one)),
      path,
    ).toBe(path === "");
  }
});

// The script of a video is a file of its bundle, with the reading of each word: a page needs the G2P only to speak.
// The words of this video have readings in words: `GB` is "Great Britain" in the lexicon of the theme, and "gigabytes"
// in one `pronounce`.
test("the article, the slides and the player of a video open with no G2P, and the voice gets the readings of its words", async ({
  page,
}) => {
  const requests: string[] = [];
  page.context().on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  // The words that the page of the player asks for. The slides ask for speech too, until the browser leaves them.
  const said: string[] = [];
  await page.exposeBinding("narrate", ({ frame }, words: string[]) => {
    if (new URL(frame.url()).pathname === "/video-lexicon/") said.push(...words);
    return { samples: 7200 * words.length, words: words.map((_, i) => 7200 * i) };
  });
  await page.addInitScript(controlledNarrator);
  await page.goto("video-lexicon/article/");
  await expect(page.locator("main")).toContainText("here the file is 4 GB.", { timeout: 30_000 });
  await page.goto("video-lexicon/slides/");
  const last = page.locator(".slide-dot").last();
  await last.click();
  await expect(page.locator(".slides")).toHaveAttribute("data-settled", (await last.getAttribute("data-slide")) ?? "", {
    timeout: 30_000,
  });
  await page.goto("video-lexicon/");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(said.filter((word) => word.includes("GB"))).toEqual(["[GB](/ɡɹˈeɪt bɹˈɪtən/)", "[GB](/ɡˈɪɡəbˌaɪts/)."]);
  expect(requests.filter(isG2pFile)).toEqual([]);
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

test("the page of a playlist: a link up to the page of all videos, its thumbnails, its title and counts, Play, the numbered list of its videos, and a link to the next playlist", async ({
  page,
}) => {
  await page.goto("basics/");
  const playlist = page.locator(".playlist-page");
  await expect(playlist.getByRole("heading", { level: 1 })).toHaveText("Basics");
  await expect(page).toHaveTitle("Basics");
  await expect(page.locator("main")).toHaveAttribute("data-view", "list");
  await expect(page.locator("main > .player")).toBeHidden();
  await expect(playlist.locator(".up-link")).toHaveText("All videos");
  await expect(playlist.locator(".counts")).toHaveText(/^\d+ videos? · \d+ chapters?$/);
  await expect(playlist).toContainText(
    "Whole videos with the kit: a first video, a formula and a bank, and a light theme.",
  );
  await test.step("the thumbnail of each video, drawn in the page", async () => {
    const thumbnails = playlist.locator(".item .thumbnail");
    await expect(thumbnails).toHaveCount(5);
    await expect(thumbnails.first()).toHaveAttribute("data-video", "bank-funding-and-solvency");
    const picture = thumbnails.first().locator("canvas");
    await expect(picture).toBeVisible({ timeout: 30_000 });
    expect(await picture.evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBe(640);
  });
  await test.step("the list: a row for each video, with its number, its title and its count of chapters", async () => {
    const items = playlist.locator("ol.videos .item");
    await expect(items.first()).toHaveAttribute("data-id", "bank-funding-and-solvency");
    await expect(items.first().locator(".title")).toHaveText("1. Bank Funding and Solvency");
    await expect(items.first()).toContainText(/\d+ chapters?/);
  });
  await test.step("Play plays the first video of the playlist at its URL, with a link up to the page", async () => {
    await page.locator(".playlist-page .play-first").click();
    await expect(page).toHaveURL((url) => url.pathname === "/bank-funding-and-solvency/");
    await expect(page.locator("main")).toHaveAttribute("data-view", "video");
    await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await expect(page.locator(".side .up-link")).toHaveText("Basics");
  });
});

test("the way up from a video: its link opens the page of the playlist, whose link opens the page of all videos, with no load of the page, and pauses the player; Back shows the player again", async ({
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
  await page.locator(".side .up-link").click();
  await expect(page).toHaveURL((url) => url.pathname === "/basics/");
  await expect(page.locator(".playlist-page h1")).toHaveText("Basics");
  const all = page.locator(".playlist-page .up-link");
  await expect(all).toHaveText("All videos");
  await all.click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(page.locator(".landing h1")).toHaveText("Aula fixtures");
  await expect(page).toHaveTitle("Aula fixtures");
  await expect(main).toHaveAttribute("data-view", "list");
  await expect(main.locator("> .player")).toBeHidden();
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.goBack();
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
// and the page of a playlist do not ask for it. A move from the landing page to a video starts its
// one download, and the video plays.
test("the landing page and the page of a playlist do not download the voice; a move to a video downloads it one time", async ({
  page,
}) => {
  const weights = weightRequests(page);
  await page.goto("basics/");
  await expect(page.locator(".playlist-page .thumbnail canvas").first()).toBeVisible({ timeout: 30_000 });
  await page.goto("");
  const card = page.locator('.landing .card[data-id="equity-formula"]');
  await expect(card.locator("canvas")).toBeVisible({ timeout: 30_000 });
  expect(weights).toEqual([]);
  await card.click();
  await expect(page).toHaveURL((url) => url.pathname === "/equity-formula/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(() => weights.length).toBe(1);
});

test("the page of a video downloads the voice one time", async ({ page }) => {
  const weights = weightRequests(page);
  await page.goto("equity-formula/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await press(main.locator("button.play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(() => weights.length).toBe(1);
});

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { SITE_WEIGHTS } from "../hosts.ts";
import { MUSIC_LIBRARY } from "aula-music";
import { AULA_VOICE_WEIGHTS } from "aula-voice";
import { press } from "../controls.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { idleNarrators } from "../idle-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { profileContext } from "../profile.ts";
import { PAGES_SITE } from "../sites.ts";

const ASSETS = join(PAGES_SITE, "assets");

// The worker of the pool of the Pages build: the entry chunk `assets/<id>/pool-worker.js`. The
// pool posts a task as soon as the worker says that it is ready, but a page or a test can post
// before. A worker that is not ready to take a message when its module starts (a top-level await
// under its imports, #384) loses it, and the page waits for ever. The test posts a task at once,
// of a task module that the pool does not have: the worker must answer that its task failed.

/** The worker of the pool: the entry chunk in the build's folder, which index.html names. */
function poolWorker(): string {
  const page = readFileSync(join(ASSETS, "../index.html"), "utf8");
  const id = /src="\.\/assets\/([\da-f]{8})\/index\.js"/.exec(page)?.[1];
  if (id == null) throw new Error("index.html has no entry script in assets/<id>/");
  return `/assets/${id}/pool-worker.js`;
}

test("the worker of the pool reads a task posted when it starts", async ({ page }) => {
  // Only the origin matters here: the worker module comes from the site, not from the app.
  await page.goto("/", { waitUntil: "commit" });
  const answer: unknown = await page.evaluate(
    async (url) =>
      new Promise((resolve) => {
        const made = new Worker(url, { type: "module" });
        made.addEventListener(
          "message",
          (
            event: MessageEvent<{ kind: string; id?: number | null | undefined; message?: string | null | undefined }>,
          ) => {
            if (event.data.kind === "fail" && event.data.id === 1) resolve(event.data.message);
          },
        );
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
        made.postMessage({ kind: "task", id: 1, module: "none", name: "nothing", arg: null });
        setTimeout(() => {
          resolve("no answer");
        }, 60_000);
      }),
    poolWorker(),
  );
  expect(answer).toBe("the player's pool has no task module none");
});

// The page downloads aula-voice's weight file and the stems of the first video's music from the
// site's copy (`aula site --copy-assets`), one time, and checks their SHA-256. It keeps them in
// Cache Storage by their URL (#961, #1101). A later visit takes the kept copies, with no request.
// The test runs in a browser profile on disk (profile.ts), as a viewer's browser does, and opens
// it again for the later visit.
test("the page keeps aula-voice's weight file and the stems in Cache Storage, and a later visit does not download them", async ({
  playwright,
  browserName,
  baseURL,
  viewport,
}) => {
  if (baseURL == null) throw new Error("the project has no baseURL");
  const weights = new URL(SITE_WEIGHTS, baseURL).href;
  await using profile = await profileContext(playwright, browserName, { baseURL, viewport, serviceWorkers: "block" });
  const asked: string[] = [];
  const stems: string[] = [];
  const visit = async (context: BrowserContext, speaks: boolean): Promise<Page> => {
    // A route sees the requests of the page's workers too: the stems load in the build's worker.
    await context.route(
      (url) => url.pathname.endsWith(".wav"),
      async (route) => {
        stems.push(route.request().url());
        await route.fallback();
      },
    );
    const opened = await context.newPage();
    if (speaks) await fakeNarrator(opened, fastNarrators, 50);
    else await fakeNarrator(opened, idleNarrators, 0);
    opened.on("request", (request) => {
      if (request.url() === weights) asked.push(request.url());
    });
    await opened.goto("/a-long-music-video/");
    return opened;
  };
  const page = await visit(profile.context, false);
  const kept = (): Promise<number> =>
    page.evaluate(async (url) => {
      const copy = await (await caches.open("aula-assets")).match(url);
      return copy ? (await copy.arrayBuffer()).byteLength : 0;
    }, weights);
  await test.step("the page downloads aula-voice's weight file one time", async () => {
    await expect(page.locator('#splash li[data-stage="voice"] .splash-detail')).toHaveText("Downloaded", {
      timeout: 120_000,
    });
    expect(asked).toEqual([weights]);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
  await expect.poll(kept, { timeout: 120_000 }).toBe(AULA_VOICE_WEIGHTS.bytes);
  expect(asked).toEqual([weights]);
  /** The URLs of the stems in Cache Storage. */
  const keptStems = (): Promise<string[]> =>
    page.evaluate(async () =>
      (await (await caches.open("aula-assets")).keys()).map((key) => key.url).filter((url) => url.endsWith(".wav")),
    );
  await expect
    .poll(async () => (await keptStems()).length, { timeout: 120_000 })
    .toBe(MUSIC_LIBRARY.tracks["major-125"].instruments.length);
  expect(stems.toSorted()).toEqual((await keptStems()).toSorted());
  // The later visit speaks, so that it can play: a video plays only when all the stems of its bed
  // are loaded (ADR 06).
  const later = await visit(await profile.reopen(), true);
  await expect(later.locator('#splash li[data-stage="voice"] .splash-detail')).toHaveText("Downloaded", {
    timeout: 120_000,
  });
  await press(later.locator("main button.play"));
  await expect(later.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 120_000 });
  expect(asked).toEqual([weights]);
  expect(stems).toHaveLength(MUSIC_LIBRARY.tracks["major-125"].instruments.length);
  await expect(later.getByRole("alert")).toHaveCount(0);
});

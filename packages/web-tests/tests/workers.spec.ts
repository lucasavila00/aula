import { readFileSync } from "node:fs";
import { join } from "node:path";

import { test } from "../test.ts";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { HOSTED_WEIGHTS } from "../hosts.ts";
import { AULA_VOICE_WEIGHTS } from "../../aula-narration/src/aula-voice.ts";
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

// The site has no copy of aula-voice's weight file: the page downloads it from its host (#956),
// one time, and checks its SHA-256. It keeps it in Cache Storage by its URL (#961).
// A later visit takes the kept copy, with no request. The test runs in a browser profile on disk
// (profile.ts), as a viewer's browser does, and opens it again for the later visit.
test("the page keeps aula-voice's weight file in Cache Storage, and a later visit does not download it", async ({
  playwright,
  browserName,
  baseURL,
  viewport,
}) => {
  if (baseURL == null) throw new Error("the project has no baseURL");
  await using profile = await profileContext(playwright, browserName, { baseURL, viewport, serviceWorkers: "block" });
  const asked: string[] = [];
  const visit = async (context: BrowserContext): Promise<Page> => {
    const opened = await context.newPage();
    await fakeNarrator(opened, idleNarrators, 0);
    opened.on("request", (request) => {
      if (request.url() === HOSTED_WEIGHTS) asked.push(request.url());
    });
    await opened.goto("/");
    return opened;
  };
  const page = await visit(profile.context);
  const kept = (): Promise<number> =>
    page.evaluate(async (url) => {
      const copy = await (await caches.open("aula-assets")).match(url);
      return copy ? (await copy.arrayBuffer()).byteLength : 0;
    }, HOSTED_WEIGHTS);
  await test.step("the page downloads aula-voice's weight file from its host one time", async () => {
    await expect(page.locator('#splash li[data-stage="voice"] .splash-detail')).toHaveText("Downloaded", {
      timeout: 120_000,
    });
    expect(asked).toEqual([HOSTED_WEIGHTS]);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
  await expect.poll(kept, { timeout: 120_000 }).toBe(AULA_VOICE_WEIGHTS.bytes);
  expect(asked).toEqual([HOSTED_WEIGHTS]);
  const later = await visit(await profile.reopen());
  await expect(later.locator('#splash li[data-stage="voice"] .splash-detail')).toHaveText("Downloaded", {
    timeout: 120_000,
  });
  expect(asked).toEqual([HOSTED_WEIGHTS]);
  await expect(later.getByRole("alert")).toHaveCount(0);
});

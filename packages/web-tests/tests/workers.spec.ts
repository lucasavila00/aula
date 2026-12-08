import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "../test.ts";
import { HOSTED_WEIGHTS } from "../hosts.ts";
import { idleNarrators } from "../idle-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { AULA_VOICE_WEIGHTS } from "../../aula-narration/src/aula-voice.ts";
import { PROJECTS_SITE } from "../sites.ts";

const ASSETS = join(PROJECTS_SITE, "assets");

// The worker of the pool of the Pages build: the entry chunk `assets/<id>/pool-worker.js`. The
// pool posts a task as soon as the worker says that it is ready, but a page or a test can post
// before. A worker that is not ready to take a message when its module starts (a top-level await
// under its imports, #384) loses it, and the page waits for ever. The test posts a task at once,
// of a task module that the pool does not have: the worker must answer that its task failed.

/** The worker of the pool: the entry chunk in the build's folder, which index.html names. */
function poolWorker(): string {
  const page = readFileSync(join(ASSETS, "../index.html"), "utf8");
  const id = /src="\.\/assets\/([\da-f]{8})\/index\.js"/.exec(page)?.[1];
  if (id === undefined) throw new Error("index.html has no entry script in assets/<id>/");
  return `/assets/${id}/pool-worker.js`;
}

test("the worker of the pool reads a task posted when it starts", async ({ page }) => {
  await page.goto("/");
  const answer: unknown = await page.evaluate(
    async (url) =>
      new Promise((resolve) => {
        const made = new Worker(url, { type: "module" });
        made.addEventListener("message", (event: MessageEvent<{ kind: string; id?: number; message?: string }>) => {
          if (event.data.kind === "fail" && event.data.id === 1) resolve(event.data.message);
        });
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
// checks its SHA-256, and keeps it in Cache Storage by its URL. A new load takes the kept copy.
test("the page downloads aula-voice's weight file from its host one time, and keeps it in Cache Storage", async ({
  page,
}) => {
  await fakeNarrator(page, idleNarrators);
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url() === HOSTED_WEIGHTS) asked.push(request.url());
  });
  const kept = (): Promise<number> =>
    page.evaluate(async (url) => {
      const copy = await (await caches.open("aula-assets")).match(url);
      return copy ? (await copy.arrayBuffer()).byteLength : 0;
    }, HOSTED_WEIGHTS);
  await page.goto("/");
  await expect.poll(kept, { timeout: 120_000 }).toBe(AULA_VOICE_WEIGHTS.bytes);
  expect(asked).toEqual([HOSTED_WEIGHTS]);
  await page.reload();
  // The early request of the new load has its response: the kept copy, with no request.
  expect(
    await page.evaluate(async () => {
      const request: unknown = Reflect.get(window, "aulaVoice");
      if (!(request instanceof Promise)) return 0;
      const response: unknown = await request;
      return response instanceof Response ? response.status : 0;
    }),
  ).toBe(200);
  expect(asked).toEqual([HOSTED_WEIGHTS]);
});

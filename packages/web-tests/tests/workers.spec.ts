import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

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

// A page cannot fetch a GitHub release (no CORS header), so `aula site` writes its own copy of
// aula-voice's weight file into the site. (The build of `aula web` has none: node.spec.ts.)
test("a site has aula-voice's weight file beside its page", async ({ request }) => {
  const response = await request.get(`/${AULA_VOICE_WEIGHTS.path}`);
  expect(response.status()).toBe(200);
  const body = await response.body();
  expect(createHash("sha256").update(body).digest("hex")).toBe(AULA_VOICE_WEIGHTS.sha256);
});

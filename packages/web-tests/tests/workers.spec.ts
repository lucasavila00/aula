import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

import { AULA_VOICE_WEIGHTS } from "../../aula-narration/src/aula-voice.ts";

// The real narrator worker and the build worker of the Pages build (not the fake of
// pages.spec.ts). The page posts its first message as soon as it starts a worker: the port to the
// build worker, or the first request of the build. A worker that is not ready to take it when its
// module starts (a top-level await under its imports, #384) loses it, and the page waits for
// ever.
//
// Here the model downloads from Hugging Face never end, and aula-voice's weight file comes from
// the site, so the load does not fail. The test posts a message with no request in it (null) at once. The worker's
// `message` listener reads it and throws, and the page gets the worker's `error` event. That
// error comes only from the listener: a worker that lost the message gives none.

const ASSETS = fileURLToPath(new URL("../../aula-web-pages/dist/assets", import.meta.url));

/** The file of a worker in the build: Vite names it `<name>-<hash>.js`. */
function asset(name: string): string {
  const file = readdirSync(ASSETS).find((f) => new RegExp(`^${name}-[\\w-]+\\.js$`).test(f));
  if (file === undefined) throw new Error(`the build has no ${name} in ${ASSETS}`);
  return `/assets/${file}`;
}

/** The build worker: the entry chunk `assets/<id>/build-worker.js`, in the build's folder, which
 * index.html names. */
function buildWorker(): string {
  const page = readFileSync(join(ASSETS, "../index.html"), "utf8");
  const id = /src="\.\/assets\/([\da-f]{8})\/index\.js"/.exec(page)?.[1];
  if (id === undefined) throw new Error("index.html has no entry script in assets/<id>/");
  return `/assets/${id}/build-worker.js`;
}

for (const worker of ["aula-voice-worker"]) {
  test(`the ${worker} reads a message posted when it starts`, async ({ page, context }) => {
    // Held: the request never gets an answer.
    await context.route("https://huggingface.co/**", () => undefined);
    await page.goto("/");
    const answer: unknown = await page.evaluate(
      async (url) =>
        new Promise((resolve) => {
          const made = new Worker(url, { type: "module" });
          // Only the error of the listener.
          made.addEventListener("error", (event) => {
            if (event.message.includes("destructure")) resolve(event.message);
          });
          // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
          made.postMessage(null);
          setTimeout(() => {
            resolve("no answer");
          }, 60_000);
        }),
      asset(worker),
    );
    // The listener destructures the page's message (`const { port } = event.data`).
    expect(answer).toMatch(/destructure.*null/);
  });
}

test("the build worker reads a message posted when it starts", async ({ page }) => {
  await page.goto("/");
  // The build worker gives each error to the page as a message (`kind: "error"`), with its stack.
  const answer: unknown = await page.evaluate(
    async (url) =>
      new Promise((resolve) => {
        const made = new Worker(url, { type: "module" });
        made.addEventListener("message", (event: MessageEvent<{ kind: string; message?: string }>) => {
          if (event.data.kind === "error") resolve(event.data.message);
        });
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
        made.postMessage(null);
        setTimeout(() => {
          resolve("no answer");
        }, 60_000);
      }),
    buildWorker(),
  );
  // The listener reads the kind of the message.
  expect(answer).toMatch(/null.*kind/);
});

// A page cannot fetch a GitHub release (no CORS header), so the Pages build serves its own copy of
// aula-voice's weight file. (The build of `aula web` has none: node.spec.ts.)
test("the Pages build serves aula-voice's weight file as a site asset", async ({ request }) => {
  const files = readdirSync(ASSETS).filter((name) => name.endsWith(".avw"));
  expect(files).toHaveLength(1);
  const response = await request.get(`/assets/${String(files[0])}`);
  expect(response.status()).toBe(200);
  const body = await response.body();
  expect(createHash("sha256").update(body).digest("hex")).toBe(AULA_VOICE_WEIGHTS.sha256);
});

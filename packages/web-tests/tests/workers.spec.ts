import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// The real narrator workers of the Pages build (not the fake of pages.spec.ts). The page posts
// its first speech request as soon as it starts a worker. A worker that is not ready to take it
// when its module starts (a top-level await under its imports, #384) loses it, and the page waits
// for ever. Here each model download fails (HTTP 404), so each worker answers the request with a
// failure: CI downloads no model, and the answer shows that the worker got the request.

const ASSETS = fileURLToPath(new URL("../../aula-web-pages/dist/assets", import.meta.url));

/** The file of a worker in the build: Vite names it `<name>-<hash>.js`. */
function asset(name: string): string {
  const file = readdirSync(ASSETS).find((f) => new RegExp(`^${name}-[\\w-]+\\.js$`).test(f));
  if (file === undefined) throw new Error(`the build has no ${name} in ${ASSETS}`);
  return `/assets/${file}`;
}

for (const [worker, voice] of [
  ["tiny-voca-worker", "M2"],
  ["worker", ""],
] as const) {
  test(`the ${worker} answers a request posted when it starts`, async ({ page, context }) => {
    await context.route("https://huggingface.co/**", (route) => route.fulfill({ status: 404 }));
    await page.goto("/");
    const answer: unknown = await page.evaluate(
      async ({ url, name }) =>
        new Promise((resolve) => {
          const made = new Worker(url, { type: "module", name });
          made.addEventListener("message", (event: MessageEvent<{ kind: string }>) => {
            if (event.data.kind !== "status") resolve(event.data);
          });
          made.addEventListener("error", (event) => resolve({ kind: "error", error: event.message }));
          // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
          made.postMessage({ id: 7, text: "Hello.", speed: 1 });
          setTimeout(() => resolve({ kind: "no answer" }), 60_000);
        }),
      { url: asset(worker), name: voice },
    );
    expect(answer).toMatchObject({ kind: "failed", id: 7 });
  });
}

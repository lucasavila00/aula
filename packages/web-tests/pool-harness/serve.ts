// Serves the harness of tests/pool.spec.ts on the origin of a page, under `/pool-harness/`: its
// page and its worker, bundled, and the engine's files, which the harness's page
// reads beside its bundle (`wasmName`).

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import type { Page } from "@playwright/test";
import { build } from "rolldown";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The engine's files: the core wasm files and the G2P data. */
const GENERATED = here("../../aula-engine/src/generated/");

/** The bundles of the harness, by their name. */
async function bundles(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const name of ["page", "worker"]) {
    const { output } = await build({
      input: here(`${name}.ts`),
      platform: "browser",
      transform: { target: "es2024" },
      // The engine's code reads a file in Node with node:fs: never in a page.
      external: /^node:/,
      write: false,
      output: { format: "esm", codeSplitting: false },
    });
    out.set(`${name}.js`, output[0].code);
  }
  return out;
}

let built: Promise<Map<string, string>> | null | undefined = null;

/** Serves the harness on `page`, under `/pool-harness/` of its origin. */
export async function serveHarness(page: Page): Promise<void> {
  built ??= bundles();
  const files = await built;
  await page.route("**/pool-harness/**", async (route) => {
    const name = new URL(route.request().url()).pathname.replace(/^.*\/pool-harness\//, "");
    if (name === "index.html") {
      await route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><script type="module" src="page.js"></script>',
      });
      return;
    }
    const code = files.get(name);
    if (code != null) {
      await route.fulfill({ contentType: "text/javascript", body: code });
      return;
    }
    if (name.startsWith("generated/")) {
      const body = await readFile(GENERATED + name.slice("generated/".length));
      await route.fulfill({
        contentType: name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream",
        body,
      });
      return;
    }
    await route.fulfill({ status: 404 });
  });
}

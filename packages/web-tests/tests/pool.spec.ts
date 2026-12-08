import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "@playwright/test";

import type * as cue from "../../aula-narration/src/cue-task.ts";
import { CUE_TASK } from "../../aula-narration/src/node.ts";
import { SERVER_WEIGHTS_PATH } from "../../aula-narration/src/aula-voice.ts";
import { taskRef } from "../../aula-project/src/pool.ts";
import type { EnvCapability, LogCapability, SpawnCapability } from "../../aula-cli-src/src/capabilities.ts";
import { nodePool } from "../../aula-cli-src/src/pool-node.ts";
import { serveHarness } from "../pool-harness/serve.ts";

// The browser transport of the worker pool (#939), in each browser, on the origin of `aula web`
// (the node group: the server has aula-voice's weight file). The harness (pool-harness/) puts the
// transport of aula-app in a page; the cue test runs the player's own worker of the pool.

declare global {
  interface Window {
    poolHarness: {
      cue(url: string, weights: string, words: string[]): Promise<Hashed>;
      nested(url: string): Promise<string>;
      dies(url: string): Promise<{ died: string; next: number; workers: number; crashes: string[] }>;
    };
  }
}

/** A speech, with the SHA-256 of its samples. */
interface Hashed {
  sha256: string;
  count: number;
  sampleRate: number;
  words: unknown;
}

/** The worker of the pool of the app that `aula web` serves: the entry chunk in its build's folder. */
function appWorker(): string {
  const dist = fileURLToPath(new URL("../../aula-cli-src/web/app/", import.meta.url));
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const id = /src="\.?\/?assets\/([\da-f]{8})\/index\.js"/.exec(html)?.[1];
  if (id === undefined) throw new Error("index.html has no entry script in assets/<id>/");
  return `/assets/${id}/pool-worker.js`;
}

const WORDS = ["The", "same", "cue,", "in", "Node", "and", "in", "the", "browser."];

/** The same cue in a worker process of the CLI's pool (Node's transport). */
async function nodeSpeech(): Promise<Hashed> {
  const capabilities = Capabilities.create<EnvCapability | LogCapability | SpawnCapability>({
    env: { variables: process.env, temp: os.tmpdir(), parallelism: 1 },
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
    spawn,
  });
  const pool = nodePool(capabilities, process.execPath, 1);
  try {
    const speech = await pool.run(taskRef<typeof cue.speak>(CUE_TASK, "speak"), { words: WORDS });
    const bytes = new Uint8Array(speech.samples.buffer, speech.samples.byteOffset, speech.samples.byteLength);
    return {
      sha256: createHash("sha256").update(bytes).digest("hex"),
      count: speech.samples.length,
      sampleRate: speech.sampleRate,
      words: speech.words,
    };
  } finally {
    await pool.close();
  }
}

test("a cue of aula-voice gives the same bytes in a Node worker process and in a Web Worker", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await serveHarness(page);
  await page.goto("/pool-harness/index.html");
  await page.waitForFunction(() => "poolHarness" in window);
  const [inNode, inBrowser] = await Promise.all([
    nodeSpeech(),
    page.evaluate(async ({ url, weights, words }) => window.poolHarness.cue(url, weights, words), {
      url: appWorker(),
      weights: SERVER_WEIGHTS_PATH,
      words: WORDS,
    }),
  ]);
  expect(inNode.count).toBeGreaterThan(24_000);
  expect(inBrowser).toEqual(inNode);
});

test("a task in a browser worker that puts a task on the pool gets task-in-task", async ({ page }) => {
  await serveHarness(page);
  await page.goto("/pool-harness/index.html");
  await page.waitForFunction(() => "poolHarness" in window);
  expect(await page.evaluate(async () => window.poolHarness.nested("/pool-harness/worker.js"))).toBe("task-in-task");
});

test("a worker that dies is replaced once, and its task fails with the reason", async ({ page }) => {
  await serveHarness(page);
  await page.goto("/pool-harness/index.html");
  await page.waitForFunction(() => "poolHarness" in window);
  const result = await page.evaluate(async () => window.poolHarness.dies("/pool-harness/worker.js"));
  expect(result.died).toBe("the worker stopped (the worker broke)");
  expect(result.next).toBe(4);
  expect(result.workers).toBe(2);
  expect(result.crashes).toEqual(["the worker broke"]);
});

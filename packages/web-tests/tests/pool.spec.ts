import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";
import { ENGLISH_G2P, ENGLISH_WEIGHTS, siteUrl } from "../hosts.ts";
import { hostedFileName } from "../../aula-player/src/pool/voice-files.ts";
import { memoryStorage, type Sentence } from "aula-engine";
import { liveNarrator } from "aula-voice";
import { voiceBag } from "../../dev-scripts/assets.ts";
import { playerChunk } from "../site-names.ts";
import { serveHarness } from "../pool-harness/serve.ts";
import { waitForPage } from "../test.ts";

// The browser transport of the worker pool (#939), in Chromium, on the site of the
// fixtures (it has aula-voice's weight file). The harness (pool-harness/) puts the
// transport of aula-player in a page; the speech test runs the player's own worker of the pool.

declare global {
  interface Window {
    poolHarness: {
      nested(url: string): Promise<string>;
      dies(
        url: string,
        task: "die" | "dieWithCause",
      ): Promise<{ died: string; next: number; workers: number; crashes: string[] }>;
      speech(
        url: string,
        files: Record<string, string>,
        sentence: Sentence,
      ): Promise<{ speeches: Hashed[]; workers: number; compiles: Record<string, number> }>;
    };
  }
}

/** A speech, with the SHA-256 of its samples. */
interface Hashed {
  sha256: string;
  count: number;
  words: unknown;
}

/** The worker of the pool of the app of the site. */
const appWorker = (): string => `/${playerChunk("pool-worker")}`;

const TEXT = "The same sentence, in Node and in the browser.";
const SENTENCE = { words: TEXT.split(" "), plain: TEXT };

/** The same sentence in this process. */
async function nodeSpeech(): Promise<Hashed> {
  await using runStorage = memoryStorage();
  const speech = await liveNarrator(voiceBag(runStorage), "en").speak(SENTENCE);
  const bytes = new Uint8Array(speech.samples.buffer, speech.samples.byteOffset, speech.samples.byteLength);
  return {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    count: speech.samples.length,
    words: speech.words,
  };
}

test("a sentence of the live voice gives the same bytes in Node and in two Web Workers, and the page compiles each WebAssembly file one time", async ({
  page,
}) => {
  test.setTimeout(5 * 60_000);
  await serveHarness(page);
  await page.goto("/pool-harness/index.html");
  await waitForPage(page, () => "poolHarness" in window, undefined);
  const files = Object.fromEntries(
    [ENGLISH_WEIGHTS, ...ENGLISH_G2P].map((file) => [hostedFileName(file), `/${siteUrl(file)}`]),
  );
  const [inNode, inBrowser] = await Promise.all([
    nodeSpeech(),
    page.evaluate(async (given) => window.poolHarness.speech(given.url, given.files, given.sentence), {
      url: appWorker(),
      files,
      sentence: SENTENCE,
    }),
  ]);
  expect(inNode.count).toBeGreaterThan(24_000);
  expect(inBrowser.speeches).toEqual([inNode, inNode]);
  expect(inBrowser.workers).toBe(2);
  expect(new Set(Object.values(inBrowser.compiles))).toEqual(new Set([1]));
});

test("a task in a browser worker that puts a task on the pool gets task-in-task", async ({ page }) => {
  await serveHarness(page);
  await page.goto("/pool-harness/index.html");
  await waitForPage(page, () => "poolHarness" in window, undefined);
  expect(await page.evaluate(async () => window.poolHarness.nested("/pool-harness/worker.js"))).toBe("task-in-task");
});

test("a worker that dies is replaced once, and its task fails with the reason", async ({ page }) => {
  await serveHarness(page);
  await page.goto("/pool-harness/index.html");
  await waitForPage(page, () => "poolHarness" in window, undefined);
  const result = await page.evaluate(async () => window.poolHarness.dies("/pool-harness/worker.js", "die"));
  expect(result.died).toBe("the worker stopped (the worker broke)");
  expect(result.next).toBe(4);
  expect(result.workers).toBe(2);
  expect(result.crashes).toEqual(["the worker broke"]);
});

test("a worker that dies of an error with causes gives the page each cause, in order", async ({ page }) => {
  await serveHarness(page);
  await page.goto("/pool-harness/index.html");
  await waitForPage(page, () => "poolHarness" in window, undefined);
  const result = await page.evaluate(async () => window.poolHarness.dies("/pool-harness/worker.js", "dieWithCause"));
  expect(result.crashes).toEqual(["the worker broke\ncaused by: the file did not save\ncaused by: the disk is full"]);
});

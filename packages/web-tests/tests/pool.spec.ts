import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";

import { expect, test } from "@playwright/test";
import type * as cue from "aula-voice/cue-task";
import { CUE_TASK } from "aula-voice/node";
import { AULA_VOICE_WEIGHTS, VOICES } from "aula-voice";
import { siteUrl } from "../hosts.ts";
import { hostedFileName } from "../../aula-player/src/pool/voice-files.ts";
import { PHONON_WASM } from "../../aula-player/src/pool/phonon-wasm.ts";
import { taskRef } from "aula-project";
import { type AssetsCapability, type RunStorageCapability, memoryStorage } from "aula-engine";
import type { EnvCapability, ThreadCapability } from "../../aula-cli/src/capabilities.ts";
import { getPoolMemoized } from "../../aula-cli/src/pool-node.ts";
import { serveHarness } from "../pool-harness/serve.ts";
import { waitForPage } from "../test.ts";
import { packagedFiles } from "aula-engine/node";

// The browser transport of the worker pool (#939), in each browser, on the origin of `aula web`
// (the node group: the server has aula-voice's weight file). The harness (pool-harness/) puts the
// transport of aula-player in a page; the cue test runs the player's own worker of the pool.

declare global {
  interface Window {
    poolHarness: {
      cue(url: string, weights: string, words: string[]): Promise<Hashed>;
      nested(url: string): Promise<string>;
      dies(
        url: string,
        task: "die" | "dieWithCause",
      ): Promise<{ died: string; next: number; workers: number; crashes: string[] }>;
      phonon(
        url: string,
        weights: string,
        files: Record<string, string>,
        voice: string,
        words: string[],
      ): Promise<{
        single: Hashed;
        second: Hashed;
        threaded: Hashed;
        isolated: boolean;
        workers: number;
        compiles: Record<string, number>;
      }>;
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
  const dist = fileURLToPath(new URL("../../aula-cli/web/site/", import.meta.url));
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const id = /src="\.?\/?assets\/([\da-f]{8})\/index\.js"/.exec(html)?.[1];
  if (id == null) throw new Error("index.html has no entry script in assets/<id>/");
  return `/assets/${id}/pool-worker.js`;
}

/** The path of the hosted files on the server of `aula web`. */

const WORDS = ["The", "same", "cue,", "in", "Node", "and", "in", "the", "browser."];

/** The same cue in a worker thread of the CLI's pool (Node's transport), with `voice`. */
async function nodeSpeech(voice: "aula/aula" | "phonon/maeve"): Promise<Hashed> {
  // The values of this cue: its pool closes with them.
  await using runStorage = memoryStorage();
  const capabilities = Capabilities.create<
    AssetsCapability | EnvCapability | RunStorageCapability | LogCapability | ThreadCapability | ClockCapability
  >({
    runStorage,
    assets: {
      ...packagedFiles((url) => readFile(url)),
      hosted: () => Promise.reject(new Error("no hosted file in this test")),
    },
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
    thread: (entry, options) => new Worker(entry, options),
    env: { variables: {}, temp: "", cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
    clock: {
      now: () => 0,
      wall: () => 0,
      timeout: () => new AbortController().signal,
      pause: () => Promise.resolve(),
      after: () => ({ [Symbol.dispose]: () => undefined }),
    },
  });
  const pool = getPoolMemoized(capabilities);
  const text = { plain: WORDS, sentences: [0], sentencePause: 1 };
  const speech = await pool.run(
    taskRef<typeof cue.speak>(CUE_TASK, "speak"),
    {
      words: WORDS,
      voice,
      language: "en",
      text,
    },
    {},
  );
  const bytes = new Uint8Array(speech.samples.buffer, speech.samples.byteOffset, speech.samples.byteLength);
  return {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    count: speech.samples.length,
    sampleRate: speech.sampleRate,
    words: speech.words,
  };
}

test("a sentence of Phonon gives the same bytes in Node, and with the one-thread and the thread build in a Web Worker", async ({
  page,
  browserName,
}) => {
  // The thread build in Chromium (#934, #968): the other browsers run the same code.
  test.skip(browserName !== "chromium", "Chromium only");
  test.setTimeout(5 * 60_000);
  await serveHarness(page);
  await page.goto("/pool-harness/index.html");
  await waitForPage(page, () => "poolHarness" in window, undefined);
  const voice = "phonon/maeve";
  const files = Object.fromEntries(VOICES[voice].files.map((file) => [hostedFileName(file), `/${siteUrl(file)}`]));
  // Each request for a WebAssembly file of Phonon, by the page or by a worker.
  const wasm: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (/phonon_tts[\w-]*\.wasm$/.test(pathname)) wasm.push(pathname);
  });
  const [inNode, inBrowser] = await Promise.all([
    nodeSpeech(voice),
    page.evaluate(
      async (given) => window.poolHarness.phonon(given.url, given.weights, given.files, given.voice, given.words),
      { url: appWorker(), weights: `/${siteUrl(AULA_VOICE_WEIGHTS)}`, files, voice, words: WORDS },
    ),
  ]);
  expect(inBrowser.isolated).toBe(true);
  expect(inNode.count).toBeGreaterThan(24_000);
  expect(inBrowser.single).toEqual(inNode);
  expect(inBrowser.second).toEqual(inNode);
  expect(inBrowser.threaded).toEqual(inNode);
  // Three workers: the page compiles each build one time, and each worker uses the posted module.
  // No worker fetches a WebAssembly file of Phonon.
  expect(inBrowser.workers).toBe(3);
  expect(inBrowser.compiles).toEqual({ [PHONON_WASM.one]: 1, [PHONON_WASM.threads]: 1 });
  expect(wasm.toSorted()).toEqual([
    "/pool-harness/phonon/wasm-threads/phonon_tts_simd_bg.wasm",
    "/pool-harness/phonon/wasm/phonon_tts_simd_bg.wasm",
  ]);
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

// The out-of-date notice (#1651): the line from the cache file, and the request of the latest
// version, with a fake `fetch` that keeps its calls, and files in memory.
import { expect, test } from "vitest";

import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type HighlightCapability,
  type EngineFilesCapability,
  getEngine,
  memoryStorage,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

import { type FetchLatest, LATEST_URL, refreshLatest } from "../src/update.ts";

const CACHE = "/repository/node_modules/.cache/aula/update.json";
/** The files of the engine. */
const disk = new Map<string, Uint8Array>();
const files = Capabilities.create<
  AssetsCapability | EngineFilesCapability | HighlightCapability | RunStorageCapability | TexCapability
>({
  ...(await pageEngine()),
  runStorage: memoryStorage(),
  engineFiles: {
    read: (file) => disk.get(file),
    writeAtomic: (file, bytes) => void disk.set(file, bytes),
  },
});

/** The age of the cache file at which a run asks the registry again: 24 hours. */
const DAY = 24 * 60 * 60 * 1000;

/** The line for the running aula `installed` (the engine's `update-notice`). */
const notice = (installed: string): string | null | undefined =>
  getEngine(files).engine.updateNotice("check", CACHE, installed);

const NOW = 1_800_000_000_000;

/** A fake `fetch` that keeps the URL of each call and gives `answer` to each. */
function fakeFetch(answer: (ended: Promise<void>) => Promise<Response>) {
  const calls: string[] = [];
  const fetch: FetchLatest = (url, ended) => {
    calls.push(url);
    return answer(ended);
  };
  return { fetch, calls };
}

const answer = (body: unknown, status: number) => () => Promise.resolve(Response.json(body, { status }));

/** A command that does not end. */
const open = new Promise<void>(() => undefined);

test("a run asks for the latest version once a day, and a higher one gives the line", async () => {
  await using _run = await videoRun(files);
  const { fetch, calls } = fakeFetch(answer({ version: "0.35.0", name: "@beff/aula-cli" }, 200));
  expect(notice("0.33.0")).toBeUndefined();
  for (const now of [NOW, NOW + 1000, NOW + DAY]) await refreshLatest(files, fetch, now, CACHE, open);
  expect(calls).toEqual([LATEST_URL, LATEST_URL]);
  expect(notice("0.33.0")).toBe(
    "aula 0.33.0 is out of date: 0.35.0 is the latest. Run npx -y @beff/aula-cli@latest install and read the changelogs.",
  );
  // A higher number, not a higher text; the same or a higher version, or one of another form, has no line.
  expect(notice("0.9.0")).toContain("0.35.0 is the latest");
  for (const installed of ["0.35.0", "0.36.0", "0.0.0-dev"]) expect(notice(installed)).toBeUndefined();
});

test("a failed request, a 404, an answer with no version and an answer that is not JSON write nothing", async () => {
  await using _run = await videoRun(files);
  for (const failing of [
    () => Promise.reject(new TypeError("fetch failed")),
    answer({ error: "Not found" }, 404),
    answer({ name: "@beff/aula-cli" }, 200),
    () => Promise.resolve(new Response("not json")),
  ]) {
    disk.clear();
    const { fetch, calls } = fakeFetch(failing);
    await refreshLatest(files, fetch, NOW, CACHE, open);
    expect(calls).toHaveLength(1);
    expect(disk.size).toBe(0);
  }
});

test("the end of the command ends a request that has no answer yet, and nothing is written", async () => {
  await using _run = await videoRun(files);
  disk.clear();
  // The fake keeps the request open, as `fetch` does, until the command ends.
  const started = Promise.withResolvers<void>();
  const { fetch } = fakeFetch(async (ended) => {
    started.resolve();
    await ended;
    throw new Error("the command ended");
  });
  const { promise: ended, resolve: end } = Promise.withResolvers<void>();
  const refreshed = refreshLatest(files, fetch, NOW, CACHE, ended);
  await started.promise;
  end();
  await refreshed;
  expect(disk.size).toBe(0);
});

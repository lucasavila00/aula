// The out-of-date notice (#1651): the line from the cache file, and the request of the latest
// version, with a fake `fetch` that keeps its calls, and a temporary folder.
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { getEngine } from "aula-engine";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

import { type FetchLatest, LATEST_URL, refreshLatest } from "../src/update.ts";

const files = await nodeEngine();

/** The age of the cache file at which a run asks the registry again: 24 hours. */
const DAY = 24 * 60 * 60 * 1000;

/** The notice of the cache file `file` for the running CLI `installed` (the engine's
 * `update-notice`). */
async function notice(file: string, installed: string): Promise<string | null | undefined> {
  return getEngine(files).engine.updateNotice("check", file, installed);
}

const NOW = 1_800_000_000_000;

/** A fake `fetch` that keeps the URL of each call and gives `answer` to each. */
function fakeFetch(answer: (signal: AbortSignal) => Promise<Response>) {
  const calls: string[] = [];
  const fetch: FetchLatest = (url, init) => {
    calls.push(url);
    return answer(init.signal);
  };
  return { fetch, calls };
}

const answer = (body: unknown, status: number) => () => Promise.resolve(Response.json(body, { status }));

/** A signal that nothing ends. */
const open = new AbortController().signal;

async function folder() {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-update-"));
  return { temp, cache: path.join(temp.path, ".cache", "aula", "update.json") };
}

async function writeCache(cache: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(cache), { recursive: true });
  await fs.writeFile(cache, text);
}

test("a cache file with a higher latest gives the line on each run, with no request when it is new", async () => {
  await using _run = await videoRun(files);
  const { temp, cache } = await folder();
  await using _ = temp;
  await writeCache(cache, JSON.stringify({ checked: NOW - 1000, latest: "0.35.0" }));
  const line =
    "aula 0.33.0 is out of date: 0.35.0 is the latest. Run npx -y @beff/aula-cli@latest install and read the changelogs.";
  const { fetch, calls } = fakeFetch(answer({ version: "0.36.0" }, 200));
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await notice(cache, "0.33.0")).toBe(line);
    await refreshLatest(files, fetch, NOW, cache, open);
  }
  expect(calls).toEqual([]);
  // A higher number, not a higher text: 0.10.0 is higher than 0.9.0.
  await writeCache(cache, JSON.stringify({ checked: NOW, latest: "0.10.0" }));
  expect(await notice(cache, "0.9.0")).toContain("0.10.0 is the latest");
});

test("the same or a lower latest, no file, a file of another shape and a version of another form give no line", async () => {
  await using _run = await videoRun(files);
  const { temp, cache } = await folder();
  await using _ = temp;
  expect(await notice(cache, "0.33.0")).toBeUndefined();
  for (const kept of [
    { checked: NOW, latest: "0.33.0" },
    { checked: NOW, latest: "0.32.9" },
    { checked: NOW, latest: "0.35.0-next.1" },
    { checked: NOW },
  ]) {
    await writeCache(cache, JSON.stringify(kept));
    expect(await notice(cache, "0.33.0")).toBeUndefined();
  }
  await writeCache(cache, JSON.stringify({ checked: NOW, latest: "0.35.0" }));
  expect(await notice(cache, "0.0.0-dev")).toBeUndefined();
});

test("a cache file that is not JSON is an error with its path", async () => {
  await using _run = await videoRun(files);
  const { temp, cache } = await folder();
  await using _ = temp;
  await writeCache(cache, "{");
  await expect(notice(cache, "0.33.0")).rejects.toThrow(`read ${cache} failed`);
});

test("no file, a file a day old and a file of another shape ask one time, and a good answer writes the file", async () => {
  await using _run = await videoRun(files);
  for (const before of [undefined, { checked: NOW - DAY, latest: "0.33.0" }, { latest: 35 }]) {
    const { temp, cache } = await folder();
    await using _ = temp;
    if (before != null) await writeCache(cache, JSON.stringify(before));
    const { fetch, calls } = fakeFetch(answer({ version: "0.35.0", name: "@beff/aula-cli" }, 200));
    await refreshLatest(files, fetch, NOW, cache, open);
    expect(calls).toEqual([LATEST_URL]);
    expect(JSON.parse(await fs.readFile(cache, "utf8"))).toEqual({ checked: NOW, latest: "0.35.0" });
    expect(await notice(cache, "0.33.0")).toContain("0.35.0 is the latest");
  }
});

test("a failed request, a 404, an answer with no version and an answer that is not JSON write nothing", async () => {
  await using _run = await videoRun(files);
  for (const failing of [
    () => Promise.reject(new TypeError("fetch failed")),
    answer({ error: "Not found" }, 404),
    answer({ name: "@beff/aula-cli" }, 200),
    () => Promise.resolve(new Response("not json")),
  ]) {
    const { temp, cache } = await folder();
    await using _ = temp;
    const { fetch, calls } = fakeFetch(failing);
    await refreshLatest(files, fetch, NOW, cache, open);
    expect(calls).toHaveLength(1);
    expect(existsSync(cache)).toBe(false);
  }
});

test("the end of the command ends a request that has no answer yet, and nothing is written", async () => {
  await using _run = await videoRun(files);
  const { temp, cache } = await folder();
  await using _ = temp;
  // The fake keeps the request open, as `fetch` does, until its signal ends it.
  const started = Promise.withResolvers<void>();
  const { fetch } = fakeFetch((signal) => {
    started.resolve();
    return new Promise((_answer, fail) => signal.addEventListener("abort", () => fail(signal.reason)));
  });
  const ended = new AbortController();
  const refreshed = refreshLatest(files, fetch, NOW, cache, ended.signal);
  await started.promise;
  ended.abort();
  await refreshed;
  expect(existsSync(cache)).toBe(false);
});

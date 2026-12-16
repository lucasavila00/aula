// The out-of-date notice (#1651): the line from the cache file, and the request of the latest
// version, with a fake date, a fake `fetch` that counts its calls, and a temporary folder.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import {
  CHECK_EVERY,
  type DateCapability,
  type FetchCapability,
  LATEST_URL,
  refreshLatest,
  updateNotice,
} from "../src/update.ts";

const files = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

const NOW = 1_800_000_000_000;

/** A fake `fetch` that counts its calls, gives `answer` to each, and keeps the signal of the last. */
function fakeFetch(answer: (signal: AbortSignal) => Promise<Response>) {
  const calls: string[] = [];
  let signal: AbortSignal | undefined | null;
  const capabilities = Capabilities.extend(
    files,
    Capabilities.create<DateCapability | FetchCapability>({
      date: () => NOW,
      fetch: (url, init) => {
        calls.push(url);
        signal = init.signal;
        return answer(init.signal);
      },
    }),
  );
  return { capabilities, calls, signal: () => signal };
}

const answer = (body: unknown, status: number) => () => Promise.resolve(Response.json(body, { status }));

async function folder() {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-update-"));
  return { temp, cache: path.join(temp.path, ".cache", "aula", "update.json") };
}

async function writeCache(cache: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(cache), { recursive: true });
  await fs.writeFile(cache, text);
}

test("a cache file with a higher latest gives the line on each run, with no request when it is new", async () => {
  const { temp, cache } = await folder();
  await using _ = temp;
  await writeCache(cache, JSON.stringify({ checked: NOW - 1000, latest: "0.35.0" }));
  const line =
    "aula 0.33.0 is out of date: 0.35.0 is the latest. Update the three aula packages and read their changelogs.";
  const fetch = fakeFetch(answer({ version: "0.36.0" }, 200));
  for (let run = 0; run < 2; run++) {
    using request = refreshLatest(fetch.capabilities, cache);
    expect(await updateNotice(files, cache, "0.33.0")).toBe(line);
    await request.done;
  }
  expect(fetch.calls).toEqual([]);
  // A higher number, not a higher text: 0.10.0 is higher than 0.9.0.
  await writeCache(cache, JSON.stringify({ checked: NOW, latest: "0.10.0" }));
  expect(await updateNotice(files, cache, "0.9.0")).toContain("0.10.0 is the latest");
});

test("the same or a lower latest, no file, a file that does not parse and another form give no line", async () => {
  const { temp, cache } = await folder();
  await using _ = temp;
  expect(await updateNotice(files, cache, "0.33.0")).toBeUndefined();
  for (const text of [
    JSON.stringify({ checked: NOW, latest: "0.33.0" }),
    JSON.stringify({ checked: NOW, latest: "0.32.9" }),
    JSON.stringify({ checked: NOW, latest: "0.35.0-next.1" }),
    JSON.stringify({ checked: NOW }),
    "{",
  ]) {
    await writeCache(cache, text);
    expect(await updateNotice(files, cache, "0.33.0")).toBeUndefined();
  }
  await writeCache(cache, JSON.stringify({ checked: NOW, latest: "0.35.0" }));
  expect(await updateNotice(files, cache, "0.0.0-dev")).toBeUndefined();
});

test("no file, or a file a day old, asks one time: a good answer writes the file, and that run gives no line", async () => {
  for (const before of [undefined, NOW - CHECK_EVERY]) {
    const { temp, cache } = await folder();
    await using _ = temp;
    if (before != null) await writeCache(cache, JSON.stringify({ checked: before, latest: "0.33.0" }));
    const fetch = fakeFetch(answer({ version: "0.35.0", name: "@beff/aula-cli" }, 200));
    using request = refreshLatest(fetch.capabilities, cache);
    expect(await updateNotice(files, cache, "0.33.0")).toBeUndefined();
    await request.done;
    expect(fetch.calls).toEqual([LATEST_URL]);
    expect(JSON.parse(await fs.readFile(cache, "utf8"))).toEqual({ checked: NOW, latest: "0.35.0" });
    expect(await updateNotice(files, cache, "0.33.0")).toContain("0.35.0 is the latest");
  }
});

test("a failed request, a 404 and an answer with no version write nothing and do not throw", async () => {
  for (const failing of [
    () => Promise.reject(new TypeError("fetch failed")),
    answer({ error: "Not found" }, 404),
    answer({ name: "@beff/aula-cli" }, 200),
    () => Promise.resolve(new Response("not json")),
  ]) {
    const { temp, cache } = await folder();
    await using _ = temp;
    const fetch = fakeFetch(failing);
    using request = refreshLatest(fetch.capabilities, cache);
    await request.done;
    expect(fetch.calls).toHaveLength(1);
    expect(existsSync(cache)).toBe(false);
  }
});

test("the end of the command aborts a request that has no answer yet, and nothing is written", async () => {
  const { temp, cache } = await folder();
  await using _ = temp;
  // The test holds the answer, and knows when the request starts (after the cache file is read).
  const held = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  const fetch = fakeFetch(() => {
    started.resolve();
    return held.promise;
  });
  let done: Promise<void>;
  {
    using request = refreshLatest(fetch.capabilities, cache);
    done = request.done;
    await started.promise;
    expect(fetch.signal()?.aborted).toBe(false);
  }
  expect(fetch.signal()?.aborted).toBe(true);
  // The answer arrives after the end: it is dropped.
  held.resolve(Response.json({ version: "0.35.0" }));
  await done;
  expect(existsSync(cache)).toBe(false);
});

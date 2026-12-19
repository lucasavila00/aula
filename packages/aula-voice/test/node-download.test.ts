// The download of a pinned file (node.ts): one try, with no retry and no fallback. A
// failure in transport or of the body, an HTTP error, a short body and a wrong SHA-256 are an
// error that names the file and its URL, and nothing is kept. Two processes that ask for the same
// file at once each get a whole file. The fake fetch answers in order: no network.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import {
  type AssetsCapability,
  memoryStorage,
  getEngine,
  type PinnedFile,
  type RunStorageCapability,
} from "aula-engine";
import type { Http, HttpCapability, LogCapability } from "aula-engine/capability";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

import { type FsCapability, cachedAsset, checkVoiceFiles, hostedBytes, placed } from "../src/node.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const BYTES = new TextEncoder().encode("the bytes of a stem");
const FILE: PinnedFile = {
  host: "https://aula.lucasavila.com/aula-ost/stems/",
  name: "pulse-0.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};
const URL_OF_FILE = `https://aula.lucasavila.com/aula-ost/stems/${FILE.sha256}/pulse-0.wav`;

/** A `fetch` rejection as undici gives it: `fetch failed`, with the code in its cause. */
const fetchFailed = (code: string): TypeError =>
  new TypeError("fetch failed", { cause: Object.assign(new Error("socket hang up"), { code }) });

/** The bag of a download from the fake `fetch`, recording each logged line in `starts`. */
const bagOf = (fetch: Http, starts: string[]) =>
  Capabilities.create<AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability>({
    ...tested,
    fs: { ...fs, existsSync, statSync, readFileSync },
    http: fetch,
    log: {
      out: () => undefined,
      write: () => undefined,
      err: (line) => {
        starts.push(line);
      },
    },
  });

/** A fake `fetch` that counts its calls and gives `answer` each time. */
function counted(answer: () => Promise<Response>): { fetch: Http; calls: () => number } {
  let calls = 0;
  return {
    fetch: () => {
      calls++;
      return answer();
    },
    calls: () => calls,
  };
}

/** The entries of the folder of `FILE` in `cache`: a whole file and no temporary file. */
const folderOf = (cache: string): Promise<string[]> => fs.readdir(path.join(cache, FILE.sha256));

test("a download that succeeds keeps the file and reports one start", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const starts: string[] = [];
  const got = counted(() => Promise.resolve(new Response(BYTES)));
  expect(await hostedBytes(bagOf(got.fetch, starts), cacheFolder.path, null, FILE)).toEqual({
    _tag: "Right",
    right: BYTES,
  });
  expect(got.calls()).toBe(1);
  expect(starts).toEqual(["Downloading pulse-0.wav"]);
  expect(await folderOf(cacheFolder.path)).toEqual(["pulse-0.wav"]);
  // A second ask reads the kept file: no download.
  expect(await hostedBytes(bagOf(got.fetch, starts), cacheFolder.path, null, FILE)).toEqual({
    _tag: "Right",
    right: BYTES,
  });
  expect(got.calls()).toBe(1);
});

test("a file at its place in the cache is read as it is: no hash and no download", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const kept = path.join(cacheFolder.path, FILE.sha256, FILE.name);
  await fs.mkdir(path.dirname(kept), { recursive: true });
  // Other bytes than the pinned file: only a check of its SHA-256 would see them.
  await fs.writeFile(kept, "other bytes");
  const got = counted(() => Promise.resolve(new Response(BYTES)));
  expect(await hostedBytes(bagOf(got.fetch, []), cacheFolder.path, null, FILE)).toEqual({
    _tag: "Right",
    right: new TextEncoder().encode("other bytes"),
  });
  expect(got.calls()).toBe(0);
});

/** A read of the files that fails: a file that should not be read. */
const unread = (): never => {
  throw new Error("a file at its place was read");
};

test("checkVoiceFiles: the files at their places are not read and not downloaded", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  await using runStorage = memoryStorage();
  const got = counted(() => Promise.reject(fetchFailed("ECONNRESET")));
  const bag = { ...bagOf(got.fetch, []), runStorage };
  const { site } = getEngine(tested);
  for (const file of await placed(tested, site.voiceFiles("aula/aula", "en").files, null)) {
    const at = cachedAsset(cacheFolder.path, file);
    await fs.mkdir(path.dirname(at), { recursive: true });
    await fs.writeFile(at, "");
  }
  const noReads = { ...bag, fs: { ...bag.fs, readFile: unread, readFileSync: unread } };
  expect(await checkVoiceFiles(noReads, cacheFolder.path, null, "aula/aula", "en")).toEqual({
    _tag: "Right",
    right: undefined,
  });
  expect(got.calls()).toBe(0);
});

for (const { name, answer, reason } of [
  {
    name: "a fetch that rejects",
    answer: () => Promise.reject(fetchFailed("ECONNRESET")),
    reason: "ECONNRESET",
  },
  {
    name: "an HTTP 500",
    answer: () => Promise.resolve(new Response("down", { status: 500 })),
    reason: "HTTP 500",
  },
  {
    name: "an HTTP 404",
    answer: () => Promise.resolve(new Response("not here", { status: 404 })),
    reason: "HTTP 404",
  },
  {
    name: "a body that fails to arrive",
    answer: () => {
      const response = new Response(BYTES);
      Object.defineProperty(response, "arrayBuffer", { value: () => Promise.reject(fetchFailed("UND_ERR_SOCKET")) });
      return Promise.resolve(response);
    },
    reason: "UND_ERR_SOCKET",
  },
  {
    name: "a short plain body",
    answer: () => Promise.resolve(new Response(BYTES, { headers: { "Content-Length": "7" } })),
    reason: "the download is not complete",
  },
  {
    name: "a body with another SHA-256",
    answer: () => Promise.resolve(new Response(BYTES.map((b) => b ^ 1))),
    reason: "the download has the wrong SHA-256",
  },
]) {
  test(`${name} fails at once with the file, its URL and the reason, and keeps nothing`, async () => {
    await using run = await videoRun(tested);
    await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
    const got = counted(answer);
    expect(await hostedBytes(bagOf(got.fetch, []), cacheFolder.path, null, FILE)).toEqual({
      _tag: "Left",
      left: `cannot download pulse-0.wav from ${URL_OF_FILE}: ${reason}`,
    });
    expect(got.calls()).toBe(1);
    expect(existsSync(path.dirname(path.join(cacheFolder.path, FILE.sha256, FILE.name)))).toBe(false);
  });
}

test("a body with an invalid Content-Length is accepted by its SHA-256 (the length is optional in HTTP)", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const fetch: Http = () => Promise.resolve(new Response(BYTES, { headers: { "Content-Length": "not a number" } }));
  expect(await hostedBytes(bagOf(fetch, []), cacheFolder.path, null, FILE)).toEqual({ _tag: "Right", right: BYTES });
});

test("two workers that ask for the same file at once both download it, and one whole file is kept", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  // Each worker has its own bag (as each process of the pool and each test worker has): no
  // shared map. The fetch answers only when both asked, so both writes overlap.
  const asked: (() => void)[] = [];
  const fetch: Http = () =>
    new Promise((resolve) => {
      asked.push(() => resolve(new Response(BYTES)));
      if (asked.length === 2) for (const answer of asked) answer();
    });
  const [first, second] = await Promise.all([
    hostedBytes(bagOf(fetch, []), cacheFolder.path, null, FILE),
    hostedBytes(bagOf(fetch, []), cacheFolder.path, null, FILE),
  ]);
  expect(asked).toHaveLength(2);
  expect(first).toEqual({ _tag: "Right", right: BYTES });
  expect(second).toEqual({ _tag: "Right", right: BYTES });
  expect(await folderOf(cacheFolder.path)).toEqual(["pulse-0.wav"]);
  expect(new Uint8Array(await fs.readFile(path.join(cacheFolder.path, FILE.sha256, FILE.name)))).toEqual(BYTES);
});

test("checkVoiceFiles keeps a failed check: a later voice does not download the file again", async () => {
  await using run = await videoRun(tested);
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  await using runStorage = memoryStorage();
  const got = counted(() => Promise.reject(fetchFailed("ECONNRESET")));
  const bag = { ...bagOf(got.fetch, []), runStorage };
  const first = await checkVoiceFiles(bag, cacheFolder.path, null, "aula/aula", "en");
  const second = await checkVoiceFiles(bag, cacheFolder.path, null, "aula/aula", "en");
  expect(first).toEqual({
    _tag: "Left",
    left: { url: expect.stringContaining("/aula-voice.avw"), status: null, reason: "ECONNRESET" },
  });
  expect(second).toEqual(first);
  expect(got.calls()).toBe(1);
});

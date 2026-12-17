// The download of a pinned file (node.ts, #1530): one try, with no retry and no fallback. A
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

import { MUSIC_HOST, type StemFile } from "../src/music.ts";
import { type Fetch, type FsCapability, narrators } from "aula-voice/node";
import { Lazy, type RunStorageCapability, type AssetsCapability, memoryStorage } from "aula-engine";
import { musicStemFiles } from "../src/node.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const BYTES = new TextEncoder().encode("the bytes of a stem");
const FILE: StemFile = {
  host: MUSIC_HOST,
  name: "pulse-0.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};
const URL_OF_FILE = `https://aula.lucasavila.com/aula-ost/stems/${FILE.sha256}/pulse-0.wav`;

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** A `fetch` rejection as undici gives it: `fetch failed`, with the code in its cause. */
const fetchFailed = (code: string): TypeError =>
  new TypeError("fetch failed", { cause: Object.assign(new Error("socket hang up"), { code }) });

/** The options of a stem download from the fake `fetch`, recording each start in `starts`. */
const optionsFor = (cache: string, fetch: Fetch, starts: string[]) => ({
  fetch,
  cache,
  downloading: (file: string) => {
    starts.push(file);
  },
});

/** A fake `fetch` that counts its calls and gives `answer` each time. */
function counted(answer: () => Promise<Response>): { fetch: Fetch; calls: () => number } {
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
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const starts: string[] = [];
  const got = counted(() => Promise.resolve(new Response(BYTES)));
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, got.fetch, starts), [FILE])).toEqual([BYTES]);
  expect(got.calls()).toBe(1);
  expect(starts).toEqual(["pulse-0.wav"]);
  expect(await folderOf(cacheFolder.path)).toEqual(["pulse-0.wav"]);
  // A second ask reads the kept file: no download.
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, got.fetch, starts), [FILE])).toEqual([BYTES]);
  expect(got.calls()).toBe(1);
});

test("a kept file with another SHA-256 is downloaded again", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const kept = path.join(cacheFolder.path, FILE.sha256, FILE.name);
  await fs.mkdir(path.dirname(kept), { recursive: true });
  await fs.writeFile(kept, "a damaged copy");
  const got = counted(() => Promise.resolve(new Response(BYTES)));
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, got.fetch, []), [FILE])).toEqual([BYTES]);
  expect(got.calls()).toBe(1);
  expect(new Uint8Array(await fs.readFile(kept))).toEqual(BYTES);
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
    await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
    const got = counted(answer);
    await expect(musicStemFiles(capabilities, optionsFor(cacheFolder.path, got.fetch, []), [FILE])).rejects.toThrow(
      `cannot download pulse-0.wav from ${URL_OF_FILE}: ${reason}`,
    );
    expect(got.calls()).toBe(1);
    expect(existsSync(path.dirname(path.join(cacheFolder.path, FILE.sha256, FILE.name)))).toBe(false);
  });
}

test("a body with an invalid Content-Length is accepted by its SHA-256 (the length is optional in HTTP)", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const fetch: Fetch = () => Promise.resolve(new Response(BYTES, { headers: { "Content-Length": "not a number" } }));
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, []), [FILE])).toEqual([BYTES]);
});

test("two workers that ask for the same file at once both download it, and one whole file is kept", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  // Each worker has its own options (as each process of the pool and each test worker has): no
  // shared map. The fetch answers only when both asked, so both writes overlap.
  const asked: (() => void)[] = [];
  const fetch: Fetch = () =>
    new Promise((resolve) => {
      asked.push(() => resolve(new Response(BYTES)));
      if (asked.length === 2) for (const answer of asked) answer();
    });
  const [first, second] = await Promise.all([
    musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, []), [FILE]),
    musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, []), [FILE]),
  ]);
  expect(asked).toHaveLength(2);
  expect(first).toEqual([BYTES]);
  expect(second).toEqual([BYTES]);
  expect(await folderOf(cacheFolder.path)).toEqual(["pulse-0.wav"]);
  expect(new Uint8Array(await fs.readFile(path.join(cacheFolder.path, FILE.sha256, FILE.name)))).toEqual(BYTES);
});

test("voiceFileChecks keeps a failed check: a later voice does not download the file again", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  await using lazies = Lazy.scope();
  await using runStorage = memoryStorage();
  const got = counted(() => Promise.reject(fetchFailed("ECONNRESET")));
  const voices = narrators({ ...capabilities, runStorage }, optionsFor(cacheFolder.path, got.fetch, []));
  const first = await voices.files("aula/aula", "en");
  const second = await voices.files("aula/aula", "en");
  expect(first).toEqual({
    _tag: "Left",
    left: { url: expect.stringContaining("/aula-voice.avw"), status: null, reason: "ECONNRESET" },
  });
  expect(second).toEqual(first);
  expect(got.calls()).toBe(1);
});

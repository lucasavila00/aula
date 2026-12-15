// The download of a pinned file (node.ts, #1428): a transient failure of `fetch` or of the
// body, an HTTP 5xx, a short body and a wrong SHA-256 are tried again after a wait that doubles
// each time; an HTTP status below 500 is not. Each failed try is reported at once, and a try
// that succeeds after a failure reports it; a first try that succeeds reports nothing. The fake
// fetch answers in order and the fake sleep records the waits and settles at once: no network,
// no real wait.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { type StemFile } from "../src/music.ts";
import { DOWNLOAD_FIRST_WAIT, DOWNLOAD_TRIES, cachedAsset, type DownloadTried, type Fetch, type FsCapability, narrators } from "../src/node.ts";
import { musicStemFiles } from "../src/music-node.ts";

const BYTES = new TextEncoder().encode("the bytes of a stem");
const FILE: StemFile = {
  path: "pulse-0.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};
const URL_OF_FILE = `https://aula.lucasavila.com/aula-ost/stems/${FILE.sha256}/pulse-0.wav`;

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

/** A `fetch` rejection as undici gives it: `fetch failed`, with the code in its cause. */
const fetchFailed = (code: string): TypeError =>
  new TypeError("fetch failed", { cause: Object.assign(new Error("socket hang up"), { code }) });

/** The options of a stem download from the fake `fetch`, recording each wait in `waits`, each
 * reported try in `tried` and each start in `starts`. */
const optionsFor = (cache: string, fetch: Fetch, waits: number[], tried: DownloadTried[], starts: string[]) => ({
  fetch,
  sleep: (ms: number) => {
    waits.push(ms);
    return Promise.resolve();
  },
  cache,
  downloading: (file: string) => {
    starts.push(file);
  },
  downloadTried: (note: DownloadTried) => {
    tried.push(note);
  },
});

test("a fetch that rejects twice with a coded cause then succeeds: three fetches, two waits", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  const tried: DownloadTried[] = [];
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    return calls <= 2 ? Promise.reject(fetchFailed("ECONNRESET")) : Promise.resolve(new Response(BYTES));
  };
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, tried, []), [FILE])).toEqual([
    BYTES,
  ]);
  expect(calls).toBe(3);
  expect(waits).toEqual([DOWNLOAD_FIRST_WAIT, 2 * DOWNLOAD_FIRST_WAIT]);
  expect(tried).toEqual([
    { kind: "failed", file: "pulse-0.wav", attempt: 1, tries: DOWNLOAD_TRIES, reason: "ECONNRESET", retrying: true },
    { kind: "failed", file: "pulse-0.wav", attempt: 2, tries: DOWNLOAD_TRIES, reason: "ECONNRESET", retrying: true },
    { kind: "downloaded", file: "pulse-0.wav", attempt: 3, tries: DOWNLOAD_TRIES },
  ]);
  expect(existsSync(cachedAsset(cacheFolder.path, FILE))).toBe(true);
});

test("a fetch that always rejects fails with the URL and the cause code, after every try", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  const tried: DownloadTried[] = [];
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    return Promise.reject(fetchFailed("UND_ERR_SOCKET"));
  };
  await expect(
    musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, tried, []), [FILE]),
  ).rejects.toThrow(`cannot download ${URL_OF_FILE}: UND_ERR_SOCKET`);
  expect(calls).toBe(DOWNLOAD_TRIES);
  expect(waits).toEqual([DOWNLOAD_FIRST_WAIT, 2 * DOWNLOAD_FIRST_WAIT, 4 * DOWNLOAD_FIRST_WAIT]);
  expect(tried).toEqual([
    {
      kind: "failed",
      file: "pulse-0.wav",
      attempt: 1,
      tries: DOWNLOAD_TRIES,
      reason: "UND_ERR_SOCKET",
      retrying: true,
    },
    {
      kind: "failed",
      file: "pulse-0.wav",
      attempt: 2,
      tries: DOWNLOAD_TRIES,
      reason: "UND_ERR_SOCKET",
      retrying: true,
    },
    {
      kind: "failed",
      file: "pulse-0.wav",
      attempt: 3,
      tries: DOWNLOAD_TRIES,
      reason: "UND_ERR_SOCKET",
      retrying: true,
    },
    {
      kind: "failed",
      file: "pulse-0.wav",
      attempt: 4,
      tries: DOWNLOAD_TRIES,
      reason: "UND_ERR_SOCKET",
      retrying: false,
    },
  ]);
  expect(existsSync(cachedAsset(cacheFolder.path, FILE))).toBe(false);
});

test("an HTTP 500 is tried again, then succeeds", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    return Promise.resolve(calls === 1 ? new Response("not here", { status: 500 }) : new Response(BYTES));
  };
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, [], []), [FILE])).toEqual([
    BYTES,
  ]);
  expect(calls).toBe(2);
  expect(waits).toEqual([DOWNLOAD_FIRST_WAIT]);
});

test("an HTTP 404 fails at once, with the HTTP reason and no wait", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  const tried: DownloadTried[] = [];
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    return Promise.resolve(new Response("not here", { status: 404 }));
  };
  await expect(
    musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, tried, []), [FILE]),
  ).rejects.toThrow(`cannot download ${URL_OF_FILE}: HTTP 404`);
  expect(calls).toBe(1);
  expect(waits).toEqual([]);
  expect(tried).toEqual([
    { kind: "failed", file: "pulse-0.wav", attempt: 1, tries: DOWNLOAD_TRIES, reason: "HTTP 404", retrying: false },
  ]);
});

test("a body that fails to arrive is tried again, and fails with the URL and the cause code", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    const response = new Response(BYTES);
    Object.defineProperty(response, "arrayBuffer", { value: () => Promise.reject(fetchFailed("ECONNRESET")) });
    return Promise.resolve(response);
  };
  await expect(
    musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, [], []), [FILE]),
  ).rejects.toThrow(`cannot download ${URL_OF_FILE}: ECONNRESET`);
  expect(calls).toBe(DOWNLOAD_TRIES);
  expect(existsSync(cachedAsset(cacheFolder.path, FILE))).toBe(false);
});

test("a short plain body is tried again, and fails with the incomplete reason", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    return Promise.resolve(new Response(BYTES, { headers: { "Content-Length": "7" } }));
  };
  await expect(
    musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, [], []), [FILE]),
  ).rejects.toThrow(`cannot download ${URL_OF_FILE}: the download is not complete; run again to retry`);
  expect(calls).toBe(DOWNLOAD_TRIES);
  expect(existsSync(cachedAsset(cacheFolder.path, FILE))).toBe(false);
});

test("a body with an invalid Content-Length is accepted by its SHA-256 (the length is optional in HTTP)", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  const fetch: Fetch = () => Promise.resolve(new Response(BYTES, { headers: { "Content-Length": "not a number" } }));
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, [], []), [FILE])).toEqual([
    BYTES,
  ]);
  expect(waits).toEqual([]);
});

test("a body with another SHA-256 is tried again, then succeeds", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  const wrong = BYTES.map((b) => b ^ 1);
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    return Promise.resolve(new Response(calls === 1 ? wrong : BYTES));
  };
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, [], []), [FILE])).toEqual([
    BYTES,
  ]);
  expect(calls).toBe(2);
  expect(waits).toEqual([DOWNLOAD_FIRST_WAIT]);
});

test("a transport failure, then an HTTP 500, then success reports each try as it ends", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  const tried: DownloadTried[] = [];
  const starts: string[] = [];
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    if (calls === 1) return Promise.reject(fetchFailed("ECONNRESET"));
    if (calls === 2) return Promise.resolve(new Response("not here", { status: 500 }));
    return Promise.resolve(new Response(BYTES));
  };
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, tried, starts), [FILE])).toEqual(
    [BYTES],
  );
  expect(calls).toBe(3);
  expect(starts).toEqual(["pulse-0.wav"]);
  expect(tried).toEqual([
    { kind: "failed", file: "pulse-0.wav", attempt: 1, tries: DOWNLOAD_TRIES, reason: "ECONNRESET", retrying: true },
    { kind: "failed", file: "pulse-0.wav", attempt: 2, tries: DOWNLOAD_TRIES, reason: "HTTP 500", retrying: true },
    { kind: "downloaded", file: "pulse-0.wav", attempt: 3, tries: DOWNLOAD_TRIES },
  ]);
});

test("a first try that succeeds reports no try: only the start line", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  const tried: DownloadTried[] = [];
  const starts: string[] = [];
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    return Promise.resolve(new Response(BYTES));
  };
  expect(await musicStemFiles(capabilities, optionsFor(cacheFolder.path, fetch, waits, tried, starts), [FILE])).toEqual(
    [BYTES],
  );
  expect(calls).toBe(1);
  expect(starts).toEqual(["pulse-0.wav"]);
  expect(tried).toEqual([]);
  expect(waits).toEqual([]);
});

test("voiceFileChecks keeps a failed check: a later voice does not download the file again", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-"));
  const waits: number[] = [];
  let calls = 0;
  const fetch: Fetch = () => {
    calls++;
    return Promise.reject(fetchFailed("ECONNRESET"));
  };
  const voices = narrators(capabilities, optionsFor(cacheFolder.path, fetch, waits, [], []));
  const first = await voices.files("aula/aula", "en");
  const second = await voices.files("aula/aula", "en");
  expect(first).toEqual({
    _tag: "Left",
    left: { url: expect.stringContaining("/aula-voice.avw"), status: null, reason: "ECONNRESET" },
  });
  expect(second).toEqual(first);
  expect(calls).toBe(DOWNLOAD_TRIES);
});

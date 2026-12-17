import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { nodeEngine } from "@beff/aula/node";
import type { RunStorageCapability, AssetsCapability } from "aula-engine";
import { MUSIC_HOST, type StemFile } from "../src/music.ts";
import { assetCache, type FsCapability } from "aula-voice/node";
import { musicStemFiles } from "../src/node.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const BYTES = new TextEncoder().encode("the bytes of a stem");
const FILE: StemFile = {
  host: MUSIC_HOST,
  name: "pulse-0.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** The place of `FILE` in the asset cache `cache`: `<cache>/<sha256>/<name>`. */
const kept = (cache: string): string => path.join(cache, FILE.sha256, FILE.name);

/** A fetch that answers `body` and records each URL. */
const fetcher = (body: Uint8Array, urls: string[]) => (url: string) => {
  urls.push(url);
  return Promise.resolve(new Response(body));
};

test("a stem downloads from the host of the stems one time, and then comes from the cache by its SHA-256", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  const urls: string[] = [];
  const options = {
    fetch: fetcher(BYTES, urls),
    cache,
    downloading: () => undefined,
  };
  expect(await musicStemFiles(capabilities, options, [FILE])).toEqual([BYTES]);
  expect(await musicStemFiles(capabilities, options, [FILE])).toEqual([BYTES]);
  expect(urls).toEqual([`https://aula.lucasavila.com/aula-ost/stems/${FILE.sha256}/pulse-0.wav`]);
  expect(await fs.readFile(kept(cache))).toEqual(Buffer.from(BYTES));
});

test("the asset cache is AULA_CACHE, or ~/.cache/aula/assets", () => {
  expect(assetCache({ AULA_CACHE: "/elsewhere" }, "/home/a")).toBe("/elsewhere");
  expect(assetCache({}, "/home/a")).toBe(path.join("/home/a", ".cache/aula/assets"));
});

test("a stem with the wrong SHA-256 is an error, and is not kept", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  const wrong = new TextEncoder().encode("other bytes of a stem");
  const options = {
    fetch: fetcher(wrong, []),
    cache,
    downloading: () => undefined,
  };
  await expect(musicStemFiles(capabilities, options, [FILE])).rejects.toThrow("has the wrong SHA-256");
  expect(existsSync(kept(cache))).toBe(false);
});

test("a compressed download is checked by its SHA-256, not by its Content-Length", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  // The host sends gzip: its Content-Length is the length of the compressed bytes, and fetch gives
  // the bytes of the file.
  const fetch = (): Promise<Response> =>
    Promise.resolve(new Response(BYTES, { headers: { "Content-Encoding": "gzip", "Content-Length": "7" } }));
  const options = {
    fetch,
    cache,
    downloading: () => undefined,
  };
  expect(await musicStemFiles(capabilities, options, [FILE])).toEqual([BYTES]);
});

test("a stem that cannot be moved in place is an error, and leaves no temporary folder", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  // A disk where the last step of the write (the rename) fails.
  const failing = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
    ...capabilities,
    fs: { ...fs, existsSync, statSync, readFileSync, rename: () => Promise.reject(new Error("the disk is full")) },
  });
  const options = {
    fetch: fetcher(BYTES, []),
    cache,
    downloading: () => undefined,
  };
  await expect(musicStemFiles(failing, options, [FILE])).rejects.toThrow("the disk is full");
  expect(await fs.readdir(path.dirname(kept(cache)))).toEqual([]);
});

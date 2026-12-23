import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { pageEngine } from "aula-engine/test";
import type { AssetsCapability, PinnedFile, RunStorageCapability } from "aula-engine";
import type { Http, HttpCapability, LogCapability } from "aula-engine/capability";

import { assetCache, type FsCapability, hostedBytes } from "../src/program.ts";

/** The root bag of a test. */
const tested = await pageEngine();

const BYTES = new TextEncoder().encode("the bytes of a stem");
const FILE: PinnedFile = {
  host: "https://assets.example/aula-cdn/aula-ost/stems/",
  name: "pulse-0-ab12cd34.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};

/** The files of the tests. */
const diskFs: Capabilities<FsCapability>["fs"] = { ...fs, existsSync, statSync, readFileSync, realpathSync };

/** The bag of a download from `fetch`, on the files `files`. */
const bagOf = (fetch: Http, files: Capabilities<FsCapability>["fs"]) =>
  Capabilities.create<AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability>({
    ...tested,
    fs: files,
    http: fetch,
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
  });

/** The place of `FILE` in the asset cache `cache`: `<cache>/<sha256>/<name>`. */
const kept = (cache: string): string => path.join(cache, FILE.sha256, FILE.name);

/** A fetch that answers `body` and records each URL. */
const fetcher = (body: Uint8Array, urls: string[]) => (url: string) => {
  urls.push(url);
  return Promise.resolve(new Response(body));
};

test("a stem downloads from the host of the stems one time, and then comes from the cache by its SHA-256", async () => {
  await using _run = await videoRun(await pageEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  const urls: string[] = [];
  const bag = bagOf(fetcher(BYTES, urls), diskFs);
  expect(await hostedBytes(bag, cache, null, FILE)).toEqual({ _tag: "Right", right: BYTES });
  expect(await hostedBytes(bag, cache, null, FILE)).toEqual({ _tag: "Right", right: BYTES });
  expect(urls).toEqual([`https://assets.example/aula-cdn/aula-ost/stems/${FILE.name}`]);
  expect(await fs.readFile(kept(cache))).toEqual(Buffer.from(BYTES));
});

test("the asset cache is AULA_CACHE, or ~/.cache/aula/assets", () => {
  expect(assetCache({ AULA_CACHE: "/elsewhere" }, "/home/a")).toBe("/elsewhere");
  expect(assetCache({}, "/home/a")).toBe(path.join("/home/a", ".cache/aula/assets"));
});

test("a stem with the wrong SHA-256 is an error, and is not kept", async () => {
  await using _run = await videoRun(await pageEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  const wrong = new TextEncoder().encode("other bytes of a stem");
  const bag = bagOf(fetcher(wrong, []), diskFs);
  expect(await hostedBytes(bag, cache, null, FILE)).toEqual({
    _tag: "Left",
    left: expect.stringContaining("has the wrong SHA-256"),
  });
  expect(existsSync(kept(cache))).toBe(false);
});

test("a compressed download is checked by its SHA-256, not by its Content-Length", async () => {
  await using _run = await videoRun(await pageEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  // The host sends gzip: its Content-Length is the length of the compressed bytes, and fetch gives
  // the bytes of the file.
  const fetch = (): Promise<Response> =>
    Promise.resolve(new Response(BYTES, { headers: { "Content-Encoding": "gzip", "Content-Length": "7" } }));
  const bag = bagOf(fetch, diskFs);
  expect(await hostedBytes(bag, cache, null, FILE)).toEqual({ _tag: "Right", right: BYTES });
});

test("a stem that cannot be moved in place is an error, and leaves no temporary folder", async () => {
  await using _run = await videoRun(await pageEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  // A disk where the last step of the write (the rename) fails.
  const failing = bagOf(fetcher(BYTES, []), {
    ...fs,
    existsSync,
    statSync,
    readFileSync,
    realpathSync,
    rename: () => Promise.reject(new Error("the disk is full")),
  });
  await expect(hostedBytes(failing, cache, null, FILE)).rejects.toThrow("the disk is full");
  expect(await fs.readdir(path.dirname(kept(cache)))).toEqual([]);
});

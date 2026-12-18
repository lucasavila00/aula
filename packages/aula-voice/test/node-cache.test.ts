import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { nodeEngine } from "@beff/aula/node";
import { type AssetsCapability, memoryStorage, type PinnedFile, type RunStorageCapability } from "aula-engine";
import type { Http, HttpCapability, LogCapability } from "aula-engine/capability";

import { assetCache, type FsCapability, hostedBytes } from "../src/node.ts";
import { npmTarball } from "./fixtures/npm-tarball.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const BYTES = new TextEncoder().encode("the bytes of a stem");
const FILE: PinnedFile = {
  host: "https://aula.lucasavila.com/aula-ost/stems/",
  name: "pulse-0.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};

/** The files of the tests. */
const nodeFs: Capabilities<FsCapability>["fs"] = { ...fs, existsSync, statSync, readFileSync };

/** The bag of a download from `fetch`, on the files `files`, with its own run storage. */
const bagOf = (fetch: Http, files: Capabilities<FsCapability>["fs"]) =>
  Capabilities.create<AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability>({
    ...tested,
    runStorage: memoryStorage(),
    fs: files,
    http: fetch,
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
  });

/** The place of `FILE` in the asset cache `cache`: `<cache>/<sha256>/<name>`. */
const kept = (cache: string): string => path.join(cache, FILE.sha256, FILE.name);

/** The tarball of the package of the stems with `bytes` as `FILE`. */
const tarballOf = (bytes: Uint8Array): Uint8Array => npmTarball([{ path: `${FILE.sha256}/${FILE.name}`, bytes }]);
const TARBALL = tarballOf(BYTES);

/** A fetch that answers `body` and records each URL. */
const fetcher = (body: Uint8Array, urls: string[]) => (url: string) => {
  urls.push(url);
  return Promise.resolve(new Response(new Uint8Array(body)));
};

test("a stem downloads from the npm package of the stems one time, and then comes from the cache by its SHA-256", async () => {
  await using run = await videoRun(await nodeEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  const urls: string[] = [];
  const bag = bagOf(fetcher(TARBALL, urls), nodeFs);
  expect(await hostedBytes(bag, cache, FILE)).toEqual({ _tag: "Right", right: BYTES });
  expect(await hostedBytes(bag, cache, FILE)).toEqual({ _tag: "Right", right: BYTES });
  expect(urls).toEqual([
    expect.stringMatching(/^https:\/\/registry\.npmjs\.org\/@beff\/aula-ost\/-\/aula-ost-.+\.tgz$/),
  ]);
  expect(await fs.readFile(kept(cache))).toEqual(Buffer.from(BYTES));
});

test("the asset cache is AULA_CACHE, or ~/.cache/aula/assets", () => {
  expect(assetCache({ AULA_CACHE: "/elsewhere" }, "/home/a")).toBe("/elsewhere");
  expect(assetCache({}, "/home/a")).toBe(path.join("/home/a", ".cache/aula/assets"));
});

test("a stem with the wrong SHA-256 is an error, and is not kept", async () => {
  await using run = await videoRun(await nodeEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  const wrong = new TextEncoder().encode("other bytes of a stem");
  const bag = bagOf(fetcher(tarballOf(wrong), []), nodeFs);
  expect(await hostedBytes(bag, cache, FILE)).toEqual({
    _tag: "Left",
    left: expect.stringContaining("has the wrong SHA-256"),
  });
  expect(existsSync(kept(cache))).toBe(false);
});

/** A fetch that says its body is gzip: its Content-Length is the length of the compressed bytes. */
const compressed = (): Promise<Response> =>
  Promise.resolve(
    new Response(new Uint8Array(TARBALL), { headers: { "Content-Encoding": "gzip", "Content-Length": "7" } }),
  );

test("a compressed download is checked by its SHA-256, not by its Content-Length", async () => {
  await using run = await videoRun(await nodeEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  // The host sends gzip: its Content-Length is the length of the compressed bytes, and fetch gives
  // the bytes of the file.
  const bag = bagOf(compressed, nodeFs);
  expect(await hostedBytes(bag, cache, FILE)).toEqual({ _tag: "Right", right: BYTES });
});

test("a stem that cannot be moved in place is an error, and leaves no temporary folder", async () => {
  await using run = await videoRun(await nodeEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const cache = cacheFolder.path;
  // A disk where the last step of the write (the rename) fails.
  const failing = bagOf(fetcher(TARBALL, []), {
    ...fs,
    existsSync,
    statSync,
    readFileSync,
    rename: () => Promise.reject(new Error("the disk is full")),
  });
  await expect(hostedBytes(failing, cache, FILE)).rejects.toThrow("the disk is full");
  expect(await fs.readdir(path.dirname(kept(cache)))).toEqual([]);
});

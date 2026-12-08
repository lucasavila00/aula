import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { MUSIC_RELEASE, musicUrl, type StemFile } from "./music.ts";
import { type FsCapability, musicFolder, musicStemFiles } from "./node.ts";

const BYTES = new TextEncoder().encode("the bytes of a stem");
const FILE: StemFile = {
  path: "pulse-0.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

/** A fetch that answers `body` and records each URL. */
const fetcher = (body: Uint8Array, urls: string[]) => (url: string) => {
  urls.push(url);
  return Promise.resolve(new Response(body));
};

test("a stem downloads from the pinned release one time, and then comes from the cache", async () => {
  await using modelsFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const models = modelsFolder.path;
  const urls: string[] = [];
  const options = { fetch: fetcher(BYTES, urls), models, downloading: () => undefined };
  expect(await musicStemFiles(capabilities, options, [FILE])).toEqual([BYTES]);
  expect(await musicStemFiles(capabilities, options, [FILE])).toEqual([BYTES]);
  expect(urls).toEqual([musicUrl(FILE)]);
  expect(musicUrl(FILE)).toBe(
    `https://github.com/lucasavila00/aula-ost/releases/download/${MUSIC_RELEASE}/pulse-0.wav`,
  );
  expect(await fs.readFile(path.join(musicFolder(models), FILE.path))).toEqual(Buffer.from(BYTES));
});

test("a stem with the wrong SHA-256 is an error, and is not kept", async () => {
  await using modelsFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const models = modelsFolder.path;
  const wrong = new TextEncoder().encode("other bytes of a stem");
  const options = { fetch: fetcher(wrong, []), models, downloading: () => undefined };
  await expect(musicStemFiles(capabilities, options, [FILE])).rejects.toThrow("has the wrong SHA-256");
  expect(existsSync(path.join(musicFolder(models), FILE.path))).toBe(false);
});

test("a stem that cannot be moved in place is an error, and leaves no temporary folder", async () => {
  await using modelsFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-music-"));
  const models = modelsFolder.path;
  // A disk where the last step of the write (the rename) fails.
  const failing = Capabilities.create<FsCapability>({
    fs: { ...fs, existsSync, statSync, readFileSync, rename: () => Promise.reject(new Error("the disk is full")) },
  });
  const options = { fetch: fetcher(BYTES, []), models, downloading: () => undefined };
  await expect(musicStemFiles(failing, options, [FILE])).rejects.toThrow("the disk is full");
  expect(await fs.readdir(musicFolder(models))).toEqual([]);
});

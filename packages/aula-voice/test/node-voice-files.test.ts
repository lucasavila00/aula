// The files of the voices, checked by file (#1369): a file that voices share (aula-voice's
// weights, and the Phonon model) is fetched once, even when the voices are asked at the same
// time. The fake fetch answers 404, so each call gives the first Left in file order; the test
// counts the fetches and the downloading lines.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";
import { type AssetsCapability, Lazy, type RunStorageCapability, memoryStorage } from "aula-engine";

import { type FsCapability, narrators } from "../src/node.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** How many of the fetched URLs end with `/${file}`. */
const fetched = (urls: readonly string[], file: string): number =>
  urls.filter((url) => url.endsWith(`/${file}`)).length;

test("two voices at the same time fetch aula-voice.avw once, with one downloading line", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-files-"));
  const urls: string[] = [];
  const downloading: string[] = [];
  await using lazies = Lazy.scope();
  await using runStorage = memoryStorage();
  const voices = narrators(
    { ...capabilities, runStorage },
    {
      fetch: (url) => {
        urls.push(url);
        return Promise.resolve(new Response("not here", { status: 404 }));
      },
      cache: cacheFolder.path,
      downloading: (file) => {
        downloading.push(file);
      },
    },
  );
  const [phonon, aula] = await Promise.all([voices.files("phonon/hugh", "en"), voices.files("aula/aula", "en")]);
  expect([phonon._tag, aula._tag]).toEqual(["Left", "Left"]);
  expect(fetched(urls, "aula-voice.avw")).toBe(1);
  expect(downloading.filter((file) => file === "aula-voice.avw")).toHaveLength(1);
});

test("two Phonon voices fetch the three shared model files once each", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-files-"));
  const urls: string[] = [];
  await using runStorage = memoryStorage();
  const voices = narrators(
    { ...capabilities, runStorage },
    {
      fetch: (url) => {
        urls.push(url);
        return Promise.resolve(new Response("not here", { status: 404 }));
      },
      cache: cacheFolder.path,
      downloading: () => undefined,
    },
  );
  await Promise.all([voices.files("phonon/hugh", "en"), voices.files("phonon/maeve", "en")]);
  for (const file of ["model.q8.gguf", "tokenizer.json", "config.json"]) {
    expect(fetched(urls, file)).toBe(1);
  }
});

// The files of the voices, checked by file: a file that voices share (aula-voice's
// weights, and the Phonon model) is fetched once, even when the voices are asked at the same
// time. The fake fetch answers 404, so each call gives the first Left in file order; the test
// counts the fetches and the downloading lines.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";
import { type AssetsCapability, type RunStorageCapability, memoryStorage } from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";

import { type FsCapability, checkVoiceFiles } from "../src/program.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

/** The bag of a test: a fetch that answers 404 and records each URL in `urls`, and a log that
 * records each line in `lines`. */
const bagOf = (urls: string[], lines: string[]) =>
  Capabilities.create<AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability>({
    ...tested,
    fs: { ...fs, existsSync, statSync, readFileSync },
    http: (url) => {
      urls.push(url);
      return Promise.resolve(new Response("not here", { status: 404 }));
    },
    log: {
      out: () => undefined,
      write: () => undefined,
      err: (line) => {
        lines.push(line);
      },
    },
  });

/** How many of the fetched URLs are of the file `<name>-<hash>.<ext>`, given as `<name>.<ext>`. */
const fetched = (urls: readonly string[], file: string): number =>
  urls.filter((url) => (url.split("/").pop() ?? "").replace(/-[0-9a-f]{8}(?=\.)/, "") === file).length;

test("two voices at the same time fetch aula-voice.avw once, with no downloading line", async () => {
  await using _run = await videoRun(await pageEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-files-"));
  const urls: string[] = [];
  const downloading: string[] = [];
  await using runStorage = memoryStorage();
  const bag = { ...bagOf(urls, downloading), runStorage };
  const [phonon, aula] = await Promise.all([
    checkVoiceFiles(bag, cacheFolder.path, null, "phonon/hugh", "en"),
    checkVoiceFiles(bag, cacheFolder.path, null, "aula/george", "en"),
  ]);
  expect([phonon._tag, aula._tag]).toEqual(["Left", "Left"]);
  expect(fetched(urls, "aula-voice.avw")).toBe(1);
  expect(downloading).toEqual([]);
});

test("two Phonon voices fetch the three shared model files once each", async () => {
  await using _run = await videoRun(await pageEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-files-"));
  const urls: string[] = [];
  await using runStorage = memoryStorage();
  const bag = { ...bagOf(urls, []), runStorage };
  await Promise.all([
    checkVoiceFiles(bag, cacheFolder.path, null, "phonon/hugh", "en"),
    checkVoiceFiles(bag, cacheFolder.path, null, "phonon/maeve", "en"),
  ]);
  for (const file of ["model.q8.gguf", "tokenizer.json", "config.json"]) {
    expect(fetched(urls, file)).toBe(1);
  }
});

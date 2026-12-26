// The files of the live voice, checked by file: a file is fetched once, even when two checks ask for it at
// the same time. The fake fetch answers 404, so each call gives the first Left in file order; the test
// counts the fetches and the downloading lines.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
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
    fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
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

test("two checks at the same time fetch aula-voice.avw once, with no downloading line", async () => {
  await using _run = await videoRun(await pageEngine());
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-files-"));
  const urls: string[] = [];
  const downloading: string[] = [];
  await using runStorage = memoryStorage();
  const bag = { ...bagOf(urls, downloading), runStorage };
  const checks = await Promise.all([
    checkVoiceFiles(bag, cacheFolder.path, null, "en"),
    checkVoiceFiles(bag, cacheFolder.path, null, "en"),
  ]);
  expect(checks.map((check) => check._tag)).toEqual(["Left", "Left"]);
  expect(fetched(urls, "aula-voice.avw")).toBe(1);
  expect(downloading).toEqual([]);
});

test("another cache folder or install gets a result of its own in one run", async () => {
  await using _run = await videoRun(await pageEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-files-"));
  const urls: string[] = [];
  await using runStorage = memoryStorage();
  const bag = { ...bagOf(urls, []), runStorage };
  const [one, two] = [path.join(folder.path, "one"), path.join(folder.path, "two")];
  await checkVoiceFiles(bag, one, null, "en");
  await checkVoiceFiles(bag, two, null, "en");
  await checkVoiceFiles(bag, two, "https://aula.example", "en");
  expect(fetched(urls, "aula-voice.avw")).toBe(3);
});

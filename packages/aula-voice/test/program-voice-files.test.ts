// The files of the live voice, checked by file: a file is fetched once, even when two checks ask for it at
// the same time. The fake fetch answers 404, so each call gives the first Left in file order; the test
// counts the fetches and the downloading lines.
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";
import { type AssetsCapability, type EngineFiles, type RunStorageCapability, memoryStorage } from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";

import { type FsCapability, checkVoiceFiles, keptTime } from "../src/program.ts";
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

/** The files of the engine on the disk: it reads and writes the kept times. */
const engineFiles: EngineFiles = {
  read: (file) => (existsSync(file) ? readFileSync(file) : null),
  writeAtomic: (file, bytes) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  },
};

test("another cache folder, install, folder of times or version of aula gets a result of its own in one run", async () => {
  await using _run = await videoRun(await pageEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-files-"));
  const urls: string[] = [];
  await using runStorage = memoryStorage();
  const bag = { ...bagOf(urls, []), engineFiles, runStorage };
  const [one, two] = [path.join(folder.path, "one"), path.join(folder.path, "two")];
  await checkVoiceFiles(bag, one, null, "en");
  await checkVoiceFiles(bag, two, null, "en");
  await checkVoiceFiles(bag, two, "https://aula.example", "en");
  expect(fetched(urls, "aula-voice.avw")).toBe(3);

  const sentence = { words: ["Hi."], plain: "Hi." };
  let made = 0;
  const make = () => {
    made += 1;
    return Promise.resolve({ tag: "no-speech" as const, val: "no-spoken" as const });
  };
  const times = [
    [one, "1.0.0"],
    [two, "1.0.0"],
    [two, "1.0.1"],
    [two, "1.0.0"],
  ] as const;
  for (const [cache, version] of times) await keptTime(bag, cache, version, "en", sentence, make);
  expect(made).toBe(3);
});

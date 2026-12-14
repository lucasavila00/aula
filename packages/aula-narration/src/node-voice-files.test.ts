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

import { AULA_VOICE_WEIGHTS } from "./aula-voice.ts";
import { type FsCapability, narrators } from "./node.ts";

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

/** How many of the fetched URLs end with `/${file}`. */
const fetched = (urls: readonly string[], file: string): number =>
  urls.filter((url) => url.endsWith(`/${file}`)).length;

test("two voices at the same time fetch aula-voice.avw once, with one downloading line", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-files-"));
  const urls: string[] = [];
  const downloading: string[] = [];
  const voices = narrators(capabilities, {
    fetch: (url) => {
      urls.push(url);
      return Promise.resolve(new Response("not here", { status: 404 }));
    },
    sleep: () => Promise.resolve(),
    cache: cacheFolder.path,
    downloadTried: () => undefined,
    downloading: (file) => {
      downloading.push(file);
    },
  });
  const [phonon, aula] = await Promise.all([voices.files("phonon/hugh", "en"), voices.files("aula/aula", "en")]);
  expect([phonon._tag, aula._tag]).toEqual(["Left", "Left"]);
  expect(fetched(urls, "aula-voice.avw")).toBe(1);
  // Node takes the weight file from its release, not from the Pages host (`voiceWeightsUrl` in node.ts).
  expect(urls.find((url) => url.endsWith("/aula-voice.avw"))).toBe(
    `https://github.com/lucasavila00/aula-voice/releases/download/models-avw-${AULA_VOICE_WEIGHTS.sha256.slice(0, 8)}/aula-voice.avw`,
  );
  expect(downloading.filter((file) => file === "aula-voice.avw")).toHaveLength(1);
});

test("two Phonon voices fetch the three shared model files once each", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-voice-files-"));
  const urls: string[] = [];
  const voices = narrators(capabilities, {
    fetch: (url) => {
      urls.push(url);
      return Promise.resolve(new Response("not here", { status: 404 }));
    },
    sleep: () => Promise.resolve(),
    cache: cacheFolder.path,
    downloadTried: () => undefined,
    downloading: () => undefined,
  });
  await Promise.all([voices.files("phonon/hugh", "en"), voices.files("phonon/maeve", "en")]);
  for (const file of ["model.q8.gguf", "tokenizer.json", "config.json"]) {
    expect(fetched(urls, file)).toBe(1);
  }
});

// aula-voice on aula-voice-tts (the CLI's narrator) is reproducible: one sentence, narrated two times by
// two fresh narrators, gives the same samples and the same word times. The model has no noise
// input.
// It gets the weight file as the CLI does: from the asset cache, downloaded there on first use. It
// runs the model. `pnpm test` runs it with the narration tests.

import os from "node:os";

import { Capabilities } from "@beff/diy";
import { type AssetsCapability, memoryStorage, type RunStorage, type RunStorageCapability } from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { voiceNarrator, type PhononCapability } from "aula-voice";
import { assetCache, type FsCapability, hostedBytes, requirePhonon } from "aula-voice/node";
import { expect, test } from "vitest";

import { silentLog, testFs } from "./fixtures/capabilities.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ASSETS = assetCache(process.env, os.homedir());
const SENTENCE = "A bank lends the deposits of savers to borrowers, plus interest.";
/** The words of `SENTENCE`, and its text: one sentence. */
const WORDS = SENTENCE.split(" ");
const TEXT = { plain: WORDS, sentences: [0], sentencePause: 1 };

/** The bag of one run, with the values of the run in `runStorage` and the hosted files in the
 * asset cache, as the CLI gets them. */
function runBag(runStorage: RunStorage) {
  const bag: Capabilities<
    AssetsCapability | FsCapability | HttpCapability | LogCapability | PhononCapability | RunStorageCapability
  > = Capabilities.create<
    AssetsCapability | FsCapability | HttpCapability | LogCapability | PhononCapability | RunStorageCapability
  >({
    ...tested,
    runStorage,
    assets: { ...tested.assets, hosted: (file) => hostedBytes(bag, ASSETS, null, file) },
    fs: testFs,
    http: (url, init) => fetch(url, init?.headers == null ? {} : { headers: init.headers }),
    log: silentLog,
    phonon: requirePhonon,
  });
  return bag;
}

test("aula-voice gives the same word times on each run", { timeout: 600_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  await using runStorage = memoryStorage();
  await using other = memoryStorage();
  const first = await voiceNarrator(runBag(runStorage), "aula/aula", "en").speak(WORDS, TEXT);
  const second = await voiceNarrator(runBag(other), "aula/aula", "en").speak(WORDS, TEXT);
  // The times depend on the model; the words and the equality do not.
  expect({
    words: WORDS.length === first.words?.length,
    sameSamples: Buffer.from(second.samples.buffer).equals(Buffer.from(first.samples.buffer)),
    sameWordTimes: JSON.stringify(second.words) === JSON.stringify(first.words),
  }).toMatchInlineSnapshot(`
      {
        "sameSamples": true,
        "sameWordTimes": true,
        "words": true,
      }
    `);
});

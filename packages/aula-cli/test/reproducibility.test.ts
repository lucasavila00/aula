// aula-voice on aula-voice-tts (the CLI's narrator) is reproducible: one sentence, narrated two times by
// two fresh narrators, gives the same samples and the same word times. The model has no noise
// input.
// It gets the weight file as the CLI does: from the asset cache, downloaded there on first use. It
// runs the model. `pnpm test` runs it with the narration tests.

import type { LogCapability } from "aula-engine/capability";
import os from "node:os";

import { Capabilities } from "@beff/diy";
import { assetCache } from "aula-voice/node";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { Lazy, type AssetsCapability, type RunStorageCapability, memoryStorage } from "aula-engine";
import { silentLog, testFs } from "./fixtures/capabilities.ts";
import { cachedNarrators } from "../src/aula-voice.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ASSETS = assetCache(process.env, os.homedir());
const SENTENCE = "A bank lends the deposits of savers to borrowers, plus interest.";
/** The words of `SENTENCE`, and its text: one sentence. */
const WORDS = SENTENCE.split(" ");
const TEXT = { plain: WORDS, sentences: [0], sentencePause: 1 };

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | LogCapability>({
  ...tested,
  fs: testFs,
  log: silentLog,
});

test("aula-voice gives the same word times on each run", { timeout: 600_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  await using lazies = Lazy.scope();
  await using runStorage = memoryStorage();
  const first = await cachedNarrators({ ...capabilities, runStorage }, fetch, ASSETS)
    .of("aula/aula", "en")
    .speak(WORDS, TEXT);
  const second = await cachedNarrators({ ...capabilities, runStorage }, fetch, ASSETS)
    .of("aula/aula", "en")
    .speak(WORDS, TEXT);
  // The times depend on the model; the words and the equality do not.
  expect({
    words: WORDS.length === first.words.length,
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

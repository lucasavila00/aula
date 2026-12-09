// aula-voice on aula-tts (the CLI's narrator) is reproducible: one sentence, narrated two times by
// two fresh narrators, gives the same samples and the same word times. The model has no noise
// input.
// It reads the release files from the models folder and never downloads:
// packages/dev-scripts/fetch-assets.ts puts them there. It runs the model. `pnpm test` runs it with
// the narration tests, after fetch-assets.ts.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";

import { Capabilities } from "@beff/diy";
import { assetCache } from "@beff/aula-narration/node";
import { expect, test } from "vitest";

import type { FsCapability, LogCapability } from "./capabilities.ts";
import { createAulaVoice } from "./aula-voice.ts";

const ASSETS = assetCache(process.env, os.homedir());
const SENTENCE = "A bank lends the deposits of savers to borrowers, plus interest.";
/** The words of `SENTENCE`, and its text: one sentence. */
const WORDS = SENTENCE.split(" ");
const TEXT = { plain: WORDS, sentences: [0], sentencePause: 1 };

const capabilities = Capabilities.create<FsCapability | LogCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: { out: () => undefined, write: () => undefined, err: () => undefined },
});

/** The narrator's `fetch`: a file that is not in the asset cache is an error that names it. The
 * same as `noDownload` of packages/dev-scripts/assets.ts, which a shell package cannot import. */
const noDownload = (url: string): Promise<Response> =>
  Promise.reject(
    new Error(
      `${url.split("/").at(-1) ?? url} is not in ${ASSETS} with its pinned SHA-256. ` +
        "The tests do not download: run `node packages/dev-scripts/fetch-assets.ts` (`pnpm test` runs it first).",
    ),
  );

test("aula-voice gives the same word times on each run", { timeout: 600_000 }, async () => {
  const first = await createAulaVoice(capabilities, noDownload, ASSETS).speak(WORDS, TEXT);
  const second = await createAulaVoice(capabilities, noDownload, ASSETS).speak(WORDS, TEXT);
  // The times depend on the model; the words and the equality do not.
  expect({
    words: first.words.map((w) => w.text),
    sameSamples: Buffer.from(second.samples.buffer).equals(Buffer.from(first.samples.buffer)),
    sameWordTimes: JSON.stringify(second.words) === JSON.stringify(first.words),
  }).toMatchInlineSnapshot(`
      {
        "sameSamples": true,
        "sameWordTimes": true,
        "words": [
          "A",
          "bank",
          "lends",
          "the",
          "deposits",
          "of",
          "savers",
          "to",
          "borrowers,",
          "plus",
          "interest.",
        ],
      }
    `);
});

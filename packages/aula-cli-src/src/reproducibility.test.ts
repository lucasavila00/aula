// tiny-voca on aula-tts (the CLI's narrator) is reproducible: one sentence, narrated two times by
// two fresh narrators, gives the same samples and the same word times. The engine's noise signal
// comes from a fixed seed.
// Outside CI it skips when the tiny-voca model files are missing; in CI they download on first
// use, and the workflow caches them. It runs the model: `pnpm test` runs it with the narration
// tests, under the heavy lock.

import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { TINY_VOCA_FILES, TINY_VOCA_REVISION } from "@beff/aula-narration";
import { expect, test } from "vitest";

import type { FsCapability, LogCapability } from "./capabilities.ts";
import { createTinyVoca } from "./tiny-voca.ts";

const MODELS = path.join(os.homedir(), ".cache/aula/models");
const SENTENCE = "A bank lends the deposits of savers to borrowers, plus interest.";

const capabilities = Capabilities.create<FsCapability | LogCapability>({
  fs: { ...fs, existsSync },
  log: { out: () => undefined, write: () => undefined, err: () => undefined },
});

const present = existsSync(path.join(MODELS, "tiny-voca", TINY_VOCA_REVISION, TINY_VOCA_FILES.weights.path));

test.skipIf(!present && process.env["CI"] === undefined)(
  "tiny-voca gives the same word times on each run",
  { timeout: 600_000 },
  async () => {
    const first = await createTinyVoca(capabilities, fetch, MODELS).speak(SENTENCE, 1);
    const second = await createTinyVoca(capabilities, fetch, MODELS).speak(SENTENCE, 1);
    // The times depend on the model; the words and the equality do not.
    expect({
      words: first.words.map((w) => `${w.text}@${String(w.char)}`),
      sameSamples: Buffer.from(second.samples.buffer).equals(Buffer.from(first.samples.buffer)),
      sameWordTimes: JSON.stringify(second.words) === JSON.stringify(first.words),
    }).toMatchInlineSnapshot(`
      {
        "sameSamples": true,
        "sameWordTimes": true,
        "words": [
          "A@0",
          "bank@2",
          "lends@7",
          "the@13",
          "deposits@17",
          "of@26",
          "savers@29",
          "to@36",
          "borrowers,@39",
          "plus@50",
          "interest.@55",
        ],
      }
    `);
  },
);

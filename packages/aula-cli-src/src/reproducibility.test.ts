// aula-voice on aula-tts (the CLI's narrator) is reproducible: one sentence, narrated two times by
// two fresh narrators, gives the same samples and the same word times. The model has no noise
// input.
// Outside CI it skips when the weight file is missing; in CI it downloads on first use, and the
// workflow caches it. It runs the model: `pnpm test` runs it with the narration
// tests, under the heavy lock.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { AULA_VOICE_WEIGHTS } from "@beff/aula-narration";
import { aulaVoiceFolder } from "@beff/aula-narration/node";
import { expect, test } from "vitest";

import type { FsCapability, LogCapability } from "./capabilities.ts";
import { createAulaVoice } from "./aula-voice.ts";

const MODELS = path.join(os.homedir(), ".cache/aula/models");
const SENTENCE = "A bank lends the deposits of savers to borrowers, plus interest.";

const capabilities = Capabilities.create<FsCapability | LogCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: { out: () => undefined, write: () => undefined, err: () => undefined },
});

const present = existsSync(path.join(aulaVoiceFolder(MODELS), AULA_VOICE_WEIGHTS.path));

test.skipIf(!present && process.env["CI"] === undefined)(
  "aula-voice gives the same word times on each run",
  { timeout: 600_000 },
  async () => {
    const first = await createAulaVoice(capabilities, fetch, MODELS).speak(SENTENCE.split(" "));
    const second = await createAulaVoice(capabilities, fetch, MODELS).speak(SENTENCE.split(" "));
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
  },
);

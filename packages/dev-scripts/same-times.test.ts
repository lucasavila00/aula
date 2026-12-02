// Every backend of one narrator gives the same word times, so the clock that `aula preview`
// draws on is the clock that plays. This test runs each backend on the same texts:
// - tiny-voca: the CLI's narrator (`createTinyVoca`: the weight file from aula-voice's release,
//   dizione's tables from tiny-voca's GGUF file) and the browser's parts (the same engine,
//   aula-tts, dizione's tables from `phonemizer.gguf` of the dizione package). The word times and
//   the length must be equal, and they must be the golden ones (`GOLDEN`): the times of ONNX
//   Runtime Web, the narrator's engine before aula-tts. It runs in CI.
// The model files download on first use, and the workflow caches tiny-voca's. Outside CI it skips
// when they are missing. It runs the models: `pnpm test` runs it with the narration tests,
// under the heavy lock.

import { existsSync, readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { speakTinyVoca, TINY_VOCA_FILES, TINY_VOCA_REVISION, tinyVocaNarrator } from "../aula-narration/src/index.ts";
import { createTinyVoca, type FsCapability } from "../aula-narration/src/node.ts";
import { tinyVocaModel } from "../aula-narration/src/tiny-voca-tts.ts";
import { phonemizerOf } from "../dizione/index.ts";

const MODELS = path.join(os.homedir(), ".cache/aula/models");

/** Texts as the script has them: a title and a heading (speed 0.9), and paragraphs with
 * clauses, numbers, a question and a long sentence. */
const TEXTS: [string, number][] = [
  ["From Request to Video.", 0.9],
  ["Words set the clock.", 0.9],
  ["A bank lends the deposits of savers to borrowers, plus interest.", 1],
  ["The engine draws each frame on the clock of the narration: 15 frames a second, 1280 by 720.", 1],
  ["Why does the move wait? It starts on the first word of its say, and not before.", 1],
  [
    "Each chapter is a list of rows; each row is one call, and its text is a tagged template, which no formatter wraps, so a search for say prints the script of the whole video, line by line, with the place of each line in its file.",
    1,
  ],
];

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync } });
/** The download and the files of the models, as the CLI gives them. */
const options = { fetch, models: MODELS, downloading: () => undefined };

const ci = process.env["CI"] !== undefined;
const tinyVocaFolder = path.join(MODELS, "tiny-voca", TINY_VOCA_REVISION);
const tinyVocaPresent = Object.values(TINY_VOCA_FILES).every((f) => existsSync(path.join(tinyVocaFolder, f.path)));

test.skipIf(!tinyVocaPresent && !ci)(
  "tiny-voca gives the same word times in the CLI and in the browser",
  { timeout: 600_000 },
  async () => {
    const cli = createTinyVoca(capabilities, options);
    // The CLI's narrator downloads the files; the browser's parts read them.
    await cli.time("Warm up.", 1);
    // The browser reads dizione's tables from phonemizer.gguf of the dizione package.
    const gguf = readFileSync(new URL("../dizione/phonemizer.gguf", import.meta.url));
    const parts = {
      model: await tinyVocaModel(new Uint8Array(readFileSync(path.join(tinyVocaFolder, TINY_VOCA_FILES.weights.path)))),
      phonemize: await phonemizerOf(new Uint8Array(gguf).buffer),
    };
    const browser = tinyVocaNarrator("wasm", () => Promise.resolve(parts));
    const clocks = [];
    for (const [text, speed] of TEXTS) {
      const [a, b] = [await cli.time(text, speed), await browser.time(text, speed)];
      expect({ text, clock: b }).toEqual({ text, clock: a });
      // `time` is `speak` without the samples.
      const spoken = speakTinyVoca(parts, text, speed);
      expect({ samples: spoken.samples.length, sampleRate: spoken.sampleRate, words: spoken.words }).toEqual(a);
      clocks.push({ text, clock: a });
    }
    expect(clocks).toMatchSnapshot();
  },
);

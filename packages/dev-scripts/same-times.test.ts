// Every backend of one narrator gives the same word times, so the clock that `aula check` passes
// is the clock that plays. This test runs each backend that CI can run, on the same texts:
// - tiny-voca: ONNX Runtime on the CPU (the CLI) and ONNX Runtime Web on WebAssembly (the
//   browser's worker, here in Node). The word times and the length must be equal.
// - Kokoro v1.0: its duration predictor (the clock of every backend) and the durations of the
//   full model on the CPU. The clocks must be equal. MLX and WebGPU do not run in CI.
// The model files download on first use, and the workflow caches them. Outside CI it skips
// when they are missing. It runs the models: `pnpm test` runs it with the narration tests,
// under the heavy lock.

import { existsSync, readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { wasmInfer } from "../aula-app/src/narrator/tiny-voca-wasm.ts";
import { Parsers } from "../aula-cli-src/src/parsers.ts";
import {
  FILES,
  REVISION,
  speakTinyVoca,
  time,
  TINY_VOCA_FILES,
  TINY_VOCA_REVISION,
  tinyVocaNarrator,
} from "../aula-narration/src/index.ts";
import { createTinyVoca, type FsCapability, kokoroClocks } from "../aula-narration/src/node.ts";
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
const options = {
  fetch,
  models: MODELS,
  tokenizer: (json: unknown) => Parsers.KokoroTokenizer.parse(json),
  downloading: () => undefined,
};

const ci = process.env["CI"] !== undefined;
const tinyVocaFolder = path.join(MODELS, "tiny-voca", TINY_VOCA_REVISION);
const tinyVocaPresent = Object.values(TINY_VOCA_FILES).every((f) => existsSync(path.join(tinyVocaFolder, f.path)));
const kokoroPresent = Object.values(FILES).every((f) =>
  existsSync(path.join(MODELS, "kokoro-v1.0-timestamped", REVISION, f)),
);

test.skipIf(!tinyVocaPresent && !ci)(
  "tiny-voca gives the same word times on the CPU and on WebAssembly",
  { timeout: 600_000 },
  async () => {
    const cpu = createTinyVoca(capabilities, { ...options, voice: "M2" });
    // The CPU narrator downloads the files; WebAssembly reads them.
    await cpu.time("Warm up.", 1);
    // The browser reads dizione's tables from phonemizer.gguf of the dizione package.
    const gguf = readFileSync(new URL("../dizione/phonemizer.gguf", import.meta.url));
    const parts = {
      infer: await wasmInfer(new Uint8Array(readFileSync(path.join(tinyVocaFolder, TINY_VOCA_FILES.model.path))), 1),
      phonemize: await phonemizerOf(new Uint8Array(gguf).buffer),
    };
    const wasm = tinyVocaNarrator("M2", "wasm", () => Promise.resolve(parts));
    for (const [text, speed] of TEXTS) {
      const [a, b] = [await cpu.time(text, speed), await wasm.time(text, speed)];
      expect({ text, clock: b }).toEqual({ text, clock: a });
      expect(a.words.length).toBeGreaterThan(0);
    }
    // `time` is `speak` without the samples.
    const [text, speed] = TEXTS[2] ?? ["", 1];
    const spoken = await speakTinyVoca(parts, "M2", text, speed);
    expect({ samples: spoken.samples.length, sampleRate: spoken.sampleRate, words: spoken.words }).toEqual(
      await cpu.time(text, speed),
    );
  },
);

test.skipIf(!kokoroPresent && !ci)(
  "Kokoro's duration predictor gives the clock of the full model",
  { timeout: 600_000 },
  async () => {
    const clocks = kokoroClocks(capabilities, options);
    const predictor = await clocks.predictor();
    const model = await clocks.model();
    for (const [text, speed] of TEXTS) {
      const a = await time(predictor.voice, predictor.predict, predictor.phonemize, text, speed);
      const b = await time(model.voice, model.predict, model.phonemize, text, speed);
      expect({ text, clock: b }).toEqual({ text, clock: a });
      expect(a.words.length).toBeGreaterThan(0);
    }
  },
);

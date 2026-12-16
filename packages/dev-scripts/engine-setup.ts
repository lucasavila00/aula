// Vitest runs this before each test file (vitest.config.ts): it gives the engine of the tests
// (test-engine.ts) to the authoring API (`setRunEngine`). A test reads it with `runEngine()`.
import { readFile } from "node:fs/promises";

import { setRunEngine } from "@beff/aula/run-engine";
import { useTaggerFiles } from "aula-engine";
import { lazyTex } from "aula-engine/node";

import { testEngine } from "./test-engine.ts";

lazyTex();
setRunEngine(testEngine);
// The taggers of the captions, from the data of their crate: each read on its first use only.
const tagger = new URL("../../crates/aula-voice-g2p/data/", import.meta.url);
const code = { "pt-BR": "pt", es: "es" } as const;
useTaggerFiles(async (language) => ({
  weights: await readFile(new URL(`tagger_${code[language]}.bin`, tagger)),
  labels: await readFile(new URL(`labels_${code[language]}.txt`, tagger)),
}));

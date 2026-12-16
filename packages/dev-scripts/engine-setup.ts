// Vitest runs this before each test file (vitest.config.ts): the tests call the engine's
// synchronous functions directly, as an entry file does after its load.
import { readFile } from "node:fs/promises";

import { initG2p, loadEngine, useTaggerFiles } from "aula-engine";
import { lazyTex } from "aula-engine/node";

lazyTex();
await loadEngine();
await initG2p();
// The taggers of the captions, from the data of their crate: each read on its first use only.
const tagger = new URL("../../crates/aula-voice-g2p/data/", import.meta.url);
const code = { "pt-BR": "pt", es: "es" } as const;
useTaggerFiles(async (language) => ({
  weights: await readFile(new URL(`tagger_${code[language]}.bin`, tagger)),
  labels: await readFile(new URL(`labels_${code[language]}.txt`, tagger)),
}));

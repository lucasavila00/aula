// Vitest runs this before each test file (vitest.config.ts): the tests call the engine's
// synchronous functions directly, as an entry file does after its load.
import { readFile } from "node:fs/promises";

import { initG2p, loadEngine, useTaggerPtFiles } from "aula-engine";
import { lazyTex } from "aula-engine/node";

lazyTex();
await loadEngine();
await initG2p();
// The pt-BR tagger of the captions, from the data of its crate: read on its first use only.
const tagger = new URL("../../crates/aula-voice-g2p/data/", import.meta.url);
useTaggerPtFiles(async () => ({
  weights: await readFile(new URL("tagger_pt.bin", tagger)),
  labels: await readFile(new URL("labels_pt.txt", tagger)),
}));

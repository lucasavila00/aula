// Vitest runs this before each test file (vitest.config.ts): the tests call the engine's
// synchronous functions directly, as an entry file does after its load.
import { initG2p, loadEngine } from "aula-engine";
import { lazyTex } from "aula-engine/node";

lazyTex();
await loadEngine();
await initG2p();

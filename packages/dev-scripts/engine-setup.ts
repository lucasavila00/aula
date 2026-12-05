// Vitest runs this before each test file (vitest.config.ts): the tests call the engine's
// synchronous functions directly, as an entry file does after its load.
import { initG2p, loadEngine, loadTex } from "@beff/aula-core/run";

await loadEngine();
await initG2p();
await loadTex();

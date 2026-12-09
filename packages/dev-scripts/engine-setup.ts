// Vitest runs this before each test file (vitest.config.ts): the tests call the engine's
// synchronous functions directly, as an entry file does after its load. A test file in a DOM
// environment (`// @vitest-environment happy-dom`: the render tests of the UI, #1049) does not use
// the engine, and does not load it: there Vite gives the engine's files http URLs that no server
// serves. A call of the engine in such a file throws: the engine is not loaded.
import { initG2p, loadEngine, loadTex } from "@beff/aula-core/run";

if (typeof document === "undefined") {
  await loadEngine();
  await initG2p();
  await loadTex();
}

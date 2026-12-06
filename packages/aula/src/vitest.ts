// Vitest `setupFiles` entry for kit tests: loads the engine once before any test constructs a
// Mobject. An import of `@beff/aula` does no async work; this file is the one place that awaits
// the load. Import it only from Vitest setup, never from a chapter, a worker or a kit module.
import { loadEngine } from "./index.ts";

await loadEngine();

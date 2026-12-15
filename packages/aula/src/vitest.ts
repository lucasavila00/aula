// `@beff/aula/vitest`: the setup module of a kit's Vitest (`setupFiles: ["@beff/aula/vitest"]`).
// Its import loads the engine component and MathJax, so each test makes Mobjects and formulas with
// no load call. It is the one entry that awaits at its import: the constructors are sync, and
// Vitest awaits a setup module before the tests. MathJax is a chunk of its own, which only this
// entry imports. The `aula` command does not use it: it loads its own engine.
import { loadEngine, loadTex } from "aula-engine";

await Promise.all([loadEngine(), loadTex()]);

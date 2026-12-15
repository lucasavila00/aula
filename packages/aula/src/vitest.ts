// `@beff/aula/vitest`: the setup module of a kit's Vitest (`setupFiles: ["@beff/aula/vitest"]`).
// Its import loads the engine component, so each test makes Mobjects with no load call. It is the
// one entry that awaits at its import: the constructors are sync, and Vitest awaits a setup
// module before the tests. MathJax loads at the first formula of a test file (`lazyTex`). The
// `aula` command does not use this entry: it loads its own engine.
import { loadEngine } from "aula-engine";
import { lazyTex } from "aula-engine/node";

lazyTex();
await loadEngine();

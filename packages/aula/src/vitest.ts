// `@beff/aula/vitest`: the setup module of a kit's Vitest (`setupFiles: ["@beff/aula/vitest"]`).
// Its import makes the engine and gives it to the authoring API, so each test makes Mobjects with
// no load call. It is the one entry that awaits at its import: the constructors are sync, and
// Vitest awaits a setup module before the tests. MathJax loads at the first formula of a test file
// (`lazyTex`). The `aula` command does not use this entry: it makes its own engine.
import { readFile } from "node:fs/promises";

import { engineClient } from "aula-engine";
import { compileEngine } from "aula-engine/capability";
import { lazyTex } from "aula-engine/node";

import { setRunEngine } from "./run-engine.ts";

lazyTex();
setRunEngine(await engineClient(await compileEngine((url) => readFile(url))));

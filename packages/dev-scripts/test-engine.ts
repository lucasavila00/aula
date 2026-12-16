// The engine of the tests: one for each Vitest worker. A worker keeps its modules from file to
// file (vitest.config.ts), so this module runs one time in each worker.
import { readFile } from "node:fs/promises";

import { engineClient, initG2p } from "aula-engine";
import { compileEngine } from "aula-engine/capability";

/** The engine client of the tests, with the G2P data. */
export const testEngine = await engineClient(await compileEngine((url) => readFile(url)));
await initG2p(testEngine);

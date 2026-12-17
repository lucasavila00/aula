// The capabilities that both Node entries make, `cli.ts` and the worker of the pool
// (`pool-worker.ts`): the files, the log, the engine and MathJax. The engine is made on its first
// use, and MathJax at the first formula. The
// main thread compiles its core modules from the files of aula-engine; a worker gets them from its
// parent, so it does not compile them again.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import {
  engineClient,
  type EngineModules,
  type LazyScope,
  type EngineCapability,
  type EngineModulesCapability,
  type TexCapability,
} from "aula-engine";
import { compileEngine } from "aula-engine/capability";
import { requireTex } from "aula-engine/node";
import type { FsCapability } from "aula-voice/node";

import type { LogCapability, LogLike } from "./capabilities.ts";

/** The bag of a Node entry: the files, `log`, the engine and MathJax. `modules` are the compiled core
 * modules of the parent thread (a worker of the pool); with none, the engine compiles them from its
 * files. The lazies of `lazies` make the engine. */
export function nodeCapabilities(
  lazies: LazyScope,
  log: LogLike,
  modules?: EngineModules | null | undefined,
): Capabilities<EngineCapability | EngineModulesCapability | FsCapability | LogCapability | TexCapability> {
  const getEngineModules = lazies.async(async () => modules ?? compileEngine((url) => fs.readFile(url)));
  const getEngine = lazies.async(async () => engineClient(await getEngineModules()));
  return Capabilities.create<EngineCapability | EngineModulesCapability | FsCapability | LogCapability | TexCapability>(
    {
      fs: { ...fs, existsSync, statSync, readFileSync },
      log,
      getEngine,
      getEngineModules,
      tex: { sync: lazies.sync(requireTex) },
    },
  );
}

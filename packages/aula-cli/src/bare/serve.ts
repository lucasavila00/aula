// The steps of the open project as one function. The native code (crates/aula-runtime/src/checking.rs and isolates.rs)
// calls `serve` one time in each isolate of a run, and then the function that it gives for each step.

import { videoRun } from "@beff/aula";
import { memoryStorage } from "aula-engine";
import type { DeclaredProject } from "aula-engine/site";

import { projectSteps, type Steps } from "../steps.ts";
import { bagOf } from "./bag.ts";
import type { IsolateHost } from "./host.ts";

/** Loads the open project, whose `aula.json` declares `declared`: the function that does a step on it. The run stays open
 * until the end of the isolate. */
export async function serve(declared: DeclaredProject, host: IsolateHost): Promise<Steps> {
  const capabilities = bagOf(host, memoryStorage());
  await videoRun(capabilities);
  return await projectSteps(capabilities, declared);
}

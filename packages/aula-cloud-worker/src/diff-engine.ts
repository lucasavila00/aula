// The diff of two snapshots (`aula diff`, WIT `diff-snapshots` of the engine): the Worker runs the
// same Rust code of aula that `aula diff` runs, from the engine wasm that the build of the Worker
// bundles (aula-engine/worker, ADR 21). The engine also gives the origin of aula's host
// (`hosted-origin`): the Worker keeps no copy of it. One engine instance is kept for the isolate.

import { type EngineClient, engineClient } from "aula-engine";
import { workerEngineModules } from "aula-engine/worker";

let engine: Promise<EngineClient> | null | undefined;

/** The engine of this isolate, loaded on the first diff. */
function loaded(): Promise<EngineClient> {
  engine ??= engineClient(workerEngineModules());
  return engine;
}

/** The JSON text of the diff from snapshot `base` (null: no base) to snapshot `head`. */
export async function diffSnapshots(base: string | null | undefined, head: string): Promise<string> {
  const client = await loaded();
  return client.engine.diffSnapshots(base, head);
}

/** The origin of aula's host, from the engine. */
export async function hostedOrigin(): Promise<string> {
  const client = await loaded();
  return client.site.hostedOrigin();
}

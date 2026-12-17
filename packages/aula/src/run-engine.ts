// The engine of the runs: the code of the videos (at its import, and in each chapter run) and the
// authoring API call it. The constructors of the authoring API are sync (ADR 08), so they cannot
// await `getEngine()`: the operation that runs the code of the videos awaits it first, and gives
// the client here (`setRunEngine`). A process or a worker has one engine. It is not a public entry:
// only the workspace imports it (`@beff/aula/run-engine`), and the package does not publish it.
import { type EngineClient, fault } from "aula-engine";

let client: EngineClient | undefined | null;

/** Gives `given` to the code of the videos and to the authoring API: call it with the client of
 * `getEngine()` before the code of a video runs. */
export function setRunEngine(given: EngineClient): void {
  client = given;
}

/** Whether a client was given: a setup module that runs before each test file makes the engine one
 * time only (`@beff/aula/vitest`). */
export function hasRunEngine(): boolean {
  return client != null;
}

/** The engine client of the runs. */
export function runEngine(): EngineClient {
  return (
    client ??
    fault("the code of the videos ran with no aula engine", 'in a Vitest test, add "@beff/aula/vitest" to setupFiles')
  );
}

/** The functions of the engine of the runs. */
export const engine = (): EngineClient["engine"] => runEngine().engine;

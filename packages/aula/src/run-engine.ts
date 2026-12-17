// The engine of a run. The constructors of the authoring API are sync (ADR 08), so they cannot
// await `getEngine()`: they read the engine of the open run here, as React's hooks read the
// dispatcher of the renderer. Only `videoRun` opens a run, and no other package sees this value.
import type { Capabilities } from "@beff/diy";
import { type EngineClient, fault, type EngineCapability } from "aula-engine";

let client: EngineClient | undefined | null;
let open = 0;

/** Opens an aula run on the engine of `capabilities`: the authoring API (`m.*`) and the run
 * functions (`readChapter`, `checkChapter`, `renderChapter`, …) work only while it is open.
 * Close it with `await using run = await videoRun(capabilities)`. A run inside a run of the
 * same engine is permitted; a run of another engine while one is open is a fault. */
export async function videoRun(capabilities: Capabilities<EngineCapability>): Promise<AsyncDisposable> {
  const given = await capabilities.getEngine();
  if (client != null && client !== given) {
    fault("an aula run started with a second engine while a run of another engine is open", "report it");
  }
  client = given;
  open += 1;
  let closed = false;
  return {
    [Symbol.asyncDispose]: () => {
      if (!closed) {
        closed = true;
        open -= 1;
        if (open === 0) client = null;
      }
      return Promise.resolve();
    },
  };
}

/** The engine client of the open run. */
export function runEngine(): EngineClient {
  return (
    client ??
    fault(
      "the authoring API (m.*) ran outside an aula run",
      "open a run first: await using run = await videoRun(capabilities); a test takes nodeEngine() of @beff/aula/node",
    )
  );
}

/** The functions of the engine of the open run. */
export const engine = (): EngineClient["engine"] => runEngine().engine;

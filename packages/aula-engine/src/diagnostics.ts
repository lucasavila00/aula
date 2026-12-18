// Diagnostics, the one format of every problem the tools report, and `Problems`: the error that
// carries them out of an operation that could not run.

import type { EngineClient } from "./load.ts";
import { diagnosticOf, engineCall, error, type Host } from "./run.ts";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";

/** The error of an operation that could not run: its diagnostics. */
export class Problems extends Error {
  readonly diagnostics: Diagnostic[];

  constructor(diagnostics: Diagnostic[]) {
    super(diagnostics.map((d) => d.message).join("\n"));
    this.diagnostics = diagnostics;
  }
}

/** The error of a wrong argument, such as an unknown project or chapter name: the message
 * says the fix, and `hint` is only for a message that does not list the valid choices. It has no
 * location and no frames, because aula's own code is not at fault. */
export function wrongArgument(message: string, hint?: string | null | undefined): Problems {
  return new Problems([error(message, { code: "wrong-argument", ...(hint == null ? {} : { hint }) })]);
}

/** Runs a plan call of the engine (`run-videos`, `run-targets`, `paragraph-cue`): its value, or
 * Problems with the diagnostic of its error, which the CLI prints as an argument error. */
export function planned<T>(client: EngineClient, run: () => T): T {
  const ran = engineCall(client, run);
  if (ran._tag === "Left") throw new Problems([ran.left]);
  return ran.right;
}

/** The diagnostics of anything thrown: Problems as they are, any other error as one diagnostic
 * (an AulaError and an engine error with their own, an error of a workspace module at its line,
 * as `host` names files). */
export function diagnosticsOf(client: EngineClient, e: unknown, host: Host): Diagnostic[] {
  return e instanceof Problems ? e.diagnostics : [diagnosticOf(client, e, "", host)];
}

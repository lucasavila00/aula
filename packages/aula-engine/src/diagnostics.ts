// Diagnostics, the one format of every problem the tools report, and the operations that carry
// `Problems`: the error of an operation that could not run.

import type { Capabilities } from "@beff/diy";

import { Problems } from "./errors.ts";
import { diagnosticOf, engineCall, error, type Host } from "./run.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";

/** The error of a wrong argument, such as an unknown project or chapter name: the message
 * says the fix, and `hint` is only for a message that does not list the valid choices. It has no
 * location and no frames, because aula's own code is not at fault. */
export function wrongArgument(message: string, hint?: string | null | undefined): Problems {
  return new Problems([error(message, { code: "wrong-argument", ...(hint == null ? {} : { hint }) })]);
}

/** Runs a plan call of the engine (`run-videos`, `run-targets`, `paragraph-cue`): its value, or
 * Problems with the diagnostic of its error, which the CLI prints as an argument error. */
export function planned<T>(capabilities: Capabilities<RunStorageCapability>, run: () => T): T {
  const ran = engineCall(capabilities, run);
  if (ran._tag === "Left") throw new Problems([ran.left]);
  return ran.right;
}

/** The diagnostics of anything thrown: Problems as they are, any other error as one diagnostic
 * (an AulaError and an engine error with their own, an error of a repository module at its line,
 * as `host` names files). */
export function diagnosticsOf(capabilities: Capabilities<RunStorageCapability>, e: unknown, host: Host): Diagnostic[] {
  return e instanceof Problems ? e.diagnostics : [diagnosticOf(capabilities, e, "", host)];
}

// Diagnostics, the one format of every problem the tools report, and the operations that carry
// `Problems`: the error of an operation that could not run.

import type { Capabilities } from "@beff/diy";

import { Problems } from "./errors.ts";
import { diagnosticOf, type Host } from "./run.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";

/** The diagnostics of anything thrown: Problems as they are, any other error as one diagnostic
 * (an AulaError and an engine error with their own, an error of a repository module at its line,
 * as `host` names files). */
export function diagnosticsOf(capabilities: Capabilities<RunStorageCapability>, e: unknown, host: Host): Diagnostic[] {
  return e instanceof Problems ? e.diagnostics : [diagnosticOf(capabilities, e, "", host)];
}

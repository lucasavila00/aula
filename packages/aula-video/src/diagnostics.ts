// Diagnostics, the one format of every problem the tools report, and `Problems`: the error that
// carries them out of an operation that could not run.

import { diagnosticOf, type Host } from "@beff/aula-core/run";
import type { Diagnostic, Location } from "@beff/aula-core/text";

export type { Diagnostic };

/** An error diagnostic with its stable `code`: the text shows it as `error[<code>]:`, and
 * docs/agents/cli.md#finding-codes lists each code. */
export function error(message: string, more: { code: string; location?: Location; hint?: string }): Diagnostic {
  return { severity: "error", message, ...more, stack: [], related: [] };
}

/** True for an error. */
export const isError = (d: Diagnostic): boolean => d.severity === "error";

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
export function wrongArgument(message: string, hint?: string): Problems {
  return new Problems([error(message, { code: "wrong-argument", ...(hint === undefined ? {} : { hint }) })]);
}

/** The diagnostics of anything thrown: Problems as they are, any other error as one diagnostic
 * (an AulaError and an engine error with their own, an error of a workspace module at its line,
 * as `host` names files). */
export function diagnosticsOf(e: unknown, host: Host): Diagnostic[] {
  return e instanceof Problems ? e.diagnostics : [diagnosticOf(e, "", host)];
}

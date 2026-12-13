// Diagnostics, the one format of every problem the tools report, and `Problems`: the error that
// carries them out of an operation that could not run.

import { diagnosticOf, error, type Host } from "@beff/aula-core/run";
import type { Diagnostic } from "@beff/aula-core/text";

export type { Diagnostic };
export { error, isError } from "@beff/aula-core/run";

/** The findings with each warning as an error (#1409): the warnings-are-errors mode of `aula
 * check`, applied only where `check` reports its findings. An error is unchanged, and a finding
 * that a rule or a kit never gave (an off rule) is not here to change. Notes are not findings
 * and are not touched. */
export function asErrors(findings: readonly Diagnostic[]): Diagnostic[] {
  return findings.map((finding) =>
    finding.severity === "warning" ? { ...finding, severity: "error" as const } : finding,
  );
}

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

/** The diagnostics of anything thrown: Problems as they are, any other error as one diagnostic
 * (an AulaError and an engine error with their own, an error of a workspace module at its line,
 * as `host` names files). */
export function diagnosticsOf(e: unknown, host: Host): Diagnostic[] {
  return e instanceof Problems ? e.diagnostics : [diagnosticOf(e, "", host)];
}

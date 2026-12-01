// Diagnostics, the one format of every problem the tools report, and `Problems`: the error that
// carries them out of a command that could not run.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import { diagnosticOf, type Host } from "@beff/aula/run";
import { renderDiagnostic, type Diagnostic, type Location } from "@beff/aula/text";
import type { FsCapability, LogCapability } from "./capabilities.ts";

export type { Diagnostic };

/** An error diagnostic. */
export function error(message: string, more: { location?: Location; hint?: string } = {}): Diagnostic {
  return { severity: "error", message, ...more, stack: [], related: [] };
}

/** True for an error. */
export const isError = (d: Diagnostic): boolean => d.severity === "error";

/** The error of a command that could not run: its diagnostics. */
export class Problems extends Error {
  readonly diagnostics: Diagnostic[];

  constructor(diagnostics: Diagnostic[]) {
    super(diagnostics.map((d) => d.message).join("\n"));
    this.diagnostics = diagnostics;
  }
}

/** The error of a wrong command line, such as an unknown project or chapter name: the message
 * says the fix, and `hint` is only for a message that does not list the valid choices. It has no
 * location and no frames, because aula's own code is not at fault. */
export function wrongArgument(message: string, hint?: string): Problems {
  return new Problems([error(message, hint === undefined ? {} : { hint })]);
}

/** The diagnostics of anything thrown: Problems as they are, any other error as one diagnostic
 * (an AulaError and an engine error with their own, an error of a workspace module at its line,
 * as `host` names files). */
export function diagnosticsOf(e: unknown, host: Host): Diagnostic[] {
  return e instanceof Problems ? e.diagnostics : [diagnosticOf(e, "", host)];
}

/** `d` with its source line from the file under `root` (the workspace root), when it has a
 * location, no source yet, and the file has that line. */
async function withSource(capabilities: Capabilities<FsCapability>, root: string, d: Diagnostic): Promise<Diagnostic> {
  if (d.source !== undefined || d.location === undefined) return d;
  const file = path.resolve(root, d.location.file);
  if (!capabilities.fs.existsSync(file)) return d;
  const text = await capabilities.fs.readFile(file, "utf8");
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const line = lines[d.location.line - 1];
  return line === undefined || d.location.line < 1 ? d : { ...d, source: line.replace(/\r$/, "") };
}

/** Prints each diagnostic in the engine's one text form, with its source line from the file
 * under `root`: each with `print` (default: `log.out`). */
export async function printDiagnostics(
  capabilities: Capabilities<FsCapability | LogCapability>,
  root: string,
  diagnostics: readonly Diagnostic[],
  print: (text: string) => void = (text) => capabilities.log.out(text),
): Promise<void> {
  for (const d of diagnostics) print(renderDiagnostic(await withSource(capabilities, root, d)));
}

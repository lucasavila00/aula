// The printing of diagnostics. The diagnostics themselves are @beff/aula-project's.

import type { Capabilities } from "@beff/diy";

import { renderDiagnostic } from "@beff/aula/text";
import type { Diagnostic } from "@beff/aula-project";
import { withSource } from "@beff/aula-project/node";
import type { FsCapability, LogCapability } from "./capabilities.ts";

export { diagnosticsOf } from "@beff/aula-project";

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

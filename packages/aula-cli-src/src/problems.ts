// The printing of diagnostics. The diagnostics themselves are @beff/aula-project's.

import type { Capabilities } from "@beff/diy";

import { loadEngine } from "@beff/aula-core/run";
import { renderDiagnostic } from "@beff/aula-core/text";
import type { Diagnostic } from "@beff/aula-project";
import { withSource } from "@beff/aula-project/node";
import type { FsCapability, LogCapability } from "./capabilities.ts";

export { diagnosticsOf } from "@beff/aula-project";

/** Prints each diagnostic in the engine's one text form, with its source line from the file
 * under `root`: each with `print` (default: `log.out`). It loads the engine if it is not loaded:
 * a wrong argument fails before the project loads it. */
export async function printDiagnostics(
  capabilities: Capabilities<FsCapability | LogCapability>,
  root: string,
  diagnostics: readonly Diagnostic[],
  print: (text: string) => void = (text) => capabilities.log.out(text),
): Promise<void> {
  await loadEngine();
  for (const d of diagnostics) print(renderDiagnostic(await withSource(capabilities, root, d)));
}

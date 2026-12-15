// The printing of diagnostics. The diagnostics themselves are aula-video's.

import type { Capabilities } from "@beff/diy";

import { loadEngine, renderDiagnostic } from "aula-engine";
import type { Diagnostic } from "aula-engine";
import { withSource } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

/** Prints each diagnostic in the engine's one text form, with its source line from the file
 * under `root`: each with `print`. It loads the engine if it is not loaded:
 * a wrong argument fails before the project loads it. */
export async function printDiagnostics(
  capabilities: Capabilities<FsCapability>,
  root: string,
  diagnostics: readonly Diagnostic[],
  print: (text: string) => void,
): Promise<void> {
  await loadEngine();
  for (const d of diagnostics) print(renderDiagnostic(await withSource(capabilities, root, d)));
}

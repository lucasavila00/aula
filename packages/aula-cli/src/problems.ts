// The printing of diagnostics. The diagnostics themselves are aula-video's.

import type { Capabilities } from "@beff/diy";

import { renderDiagnostic } from "aula-engine";
import type { Diagnostic } from "aula-engine";
import type { EngineCapability } from "aula-engine/capability";
import { withSource } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

/** Prints each diagnostic in the engine's one text form, with its source line from the file
 * under `root`: each with `print`. */
export async function printDiagnostics(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  root: string,
  diagnostics: readonly Diagnostic[],
  print: (text: string) => void,
): Promise<void> {
  const engine = await capabilities.getEngine();
  for (const d of diagnostics) print(renderDiagnostic(engine, await withSource(capabilities, root, d)));
}

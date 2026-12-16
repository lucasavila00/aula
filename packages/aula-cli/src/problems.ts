// The printing of diagnostics. The diagnostics themselves are aula-video's.

import type { Capabilities } from "@beff/diy";

import { diagnosticsOf, engine, loadEngine, renderDiagnostic } from "aula-engine";
import type { Diagnostic } from "aula-engine";
import { attempt } from "aula-project";
import { withSource } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

import type { LogCapability } from "./capabilities.ts";
import { host } from "./video.ts";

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

/** The JSON object of a check named `name` whose findings are `diagnostics`, as `aula check
 * --json` prints a video: what a `--json` command prints for an error that stopped it. */
export async function findingsJson(name: string, diagnostics: readonly Diagnostic[]): Promise<string> {
  await loadEngine();
  const model = engine.videoCheck([], {
    name,
    title: "",
    storyboard: "",
    voice: "",
    findings: [...diagnostics],
    openMoves: 0,
    targets: [],
    script: [],
    language: "",
    wordData: true,
    warningsAreErrors: false,
  });
  return engine.checkJson(model).trimEnd();
}

/** Runs `run`, a command with `--json`, named `name`: an error that stops it prints as one JSON
 * object (`findingsJson`), with the error as its finding, made as the text output makes it,
 * and the exit code is 1. */
export async function runJson(
  capabilities: Capabilities<FsCapability | LogCapability>,
  cwd: string,
  name: string,
  run: () => Promise<number>,
): Promise<number> {
  const ran = await attempt(run());
  if (ran._tag === "Right") return ran.right;
  capabilities.log.out(await findingsJson(name, diagnosticsOf(ran.left, host(capabilities, cwd))));
  return 1;
}

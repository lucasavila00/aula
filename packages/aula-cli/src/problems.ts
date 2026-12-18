// The printing of diagnostics. The diagnostics themselves are aula-video's.

import type { LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";

import { diagnosticsOf, runEngine, type Diagnostic } from "aula-engine";
import { PoolFailure } from "aula-project";
import { withSource } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

import { host } from "./video.ts";

/** Prints each diagnostic in the engine's one text form, with its source line from the file
 * under `root`: each with `print`. */
export async function printDiagnostics(
  capabilities: Capabilities<FsCapability>,
  root: string,
  diagnostics: readonly Diagnostic[],
  print: (text: string) => void,
): Promise<void> {
  for (const d of diagnostics) print(runEngine().engine.renderDiagnostic(await withSource(capabilities, root, d)));
}

/** The JSON object of a check named `name` whose findings are `diagnostics`, as `aula check
 * --json` prints a video: what a `--json` command prints for an error that stopped it. */
export async function findingsJson(name: string, diagnostics: readonly Diagnostic[]): Promise<string> {
  const { engine } = runEngine();
  const model = engine.videoCheck([], {
    name,
    title: "",
    storyboard: "",
    voice: "",
    findings: [...diagnostics],
    titleCard: { read: [], rules: [], timing: [], unspoken: [] },
    targets: [],
    script: [],
    // No video: no note reads the language.
    language: "en",
    warningsAreErrors: false,
    openMovesAreErrors: false,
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
  try {
    return await run();
  } catch (error: unknown) {
    if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
    const diagnostics = diagnosticsOf(error, host(capabilities, cwd));
    capabilities.log.out(await findingsJson(name, diagnostics));
    return 1;
  }
}

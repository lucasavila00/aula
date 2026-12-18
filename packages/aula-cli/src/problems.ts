// The printing of diagnostics. The diagnostics themselves are aula-video's.

import type { LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";

import {
  diagnosticsOf,
  renderDiagnostic,
  type AssetsCapability,
  type RunStorageCapability,
  getEngineMemoized,
  type Diagnostic,
} from "aula-engine";
import { PoolFailure } from "aula-project";
import { withSource } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

import { host } from "./video.ts";

/** Prints each diagnostic in the engine's one text form, with its source line from the file
 * under `root`: each with `print`. */
export async function printDiagnostics(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  root: string,
  diagnostics: readonly Diagnostic[],
  print: (text: string) => void,
): Promise<void> {
  const engine = await getEngineMemoized(capabilities);
  for (const d of diagnostics) print(renderDiagnostic(engine, await withSource(capabilities, root, d)));
}

/** Runs `run`, a command with `--json`, named `name`: an error that stops it prints as one JSON
 * object, with the error as its finding, made as the text output makes it, and the exit code is
 * 1. */
export async function runJson(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability>,
  cwd: string,
  name: string,
  run: () => Promise<number>,
): Promise<number> {
  try {
    return await run();
  } catch (error: unknown) {
    if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
    const engine = await getEngineMemoized(capabilities);
    const diagnostics = diagnosticsOf(engine, error, host(capabilities, engine, cwd));
    using checks = new engine.engine.CheckRun([], true, false);
    const lines = checks.series(name, diagnostics);
    for (const line of lines.err) capabilities.log.err(line);
    for (const line of lines.out) capabilities.log.out(line);
    return 1;
  }
}

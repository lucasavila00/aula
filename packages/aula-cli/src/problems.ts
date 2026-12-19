// The JSON of an error that stops a command.

import type { LogCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";

import { type AssetsCapability, diagnosticsOf, getEngineMemoized, type RunStorageCapability } from "aula-engine";
import { PoolFailure } from "aula-project";
import type { FsCapability } from "aula-voice/node";

import { host } from "./video.ts";

/** Runs `run`, a command with `--json`, named `name`: an error that stops it prints as one JSON
 * object, with the error as its finding, made as the text output makes it, and the exit code is
 * 1. */
export async function runJson(
  capabilities: Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability>,
  cwd: string,
  name: string,
  run: () => Promise<number>,
): Promise<number> {
  try {
    return await run();
  } catch (error: unknown) {
    if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
    const engine = await getEngineMemoized(capabilities);
    const diagnostics = diagnosticsOf(capabilities, error, host(capabilities, cwd));
    capabilities.log.out(engine.engine.checkErrorJson(name, diagnostics));
    return 1;
  }
}

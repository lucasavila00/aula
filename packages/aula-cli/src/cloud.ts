// The aula-cloud install of a run. The hosted files of the run (the voice weights, the G2P of the language) come from
// it, not from aula's host. With `--cloud`, it is that install. Without it, it is the `cloud`
// field of the aula.json of the project of the command (`keepCloud`), and the downloads get it from there (`getCloud`). A run
// with no project has none: its hosted files come from aula's host.

import type { Capabilities } from "@beff/diy";
import type { RunStorageCapability } from "aula-engine";

import type { EnvCapability } from "./capabilities.ts";

const KEY = "cloud";

/** Keeps the `cloud` of the aula.json of the project of the run. */
export function keepCloud(capabilities: Capabilities<RunStorageCapability>, cloud: string | null | undefined): void {
  capabilities.runStorage.set(KEY, cloud);
}

/** The aula-cloud install of the run: that of `--cloud`, else that of `keepCloud`, or null when the run has none. */
export function getCloud(capabilities: Capabilities<EnvCapability | RunStorageCapability>): string | null | undefined {
  return capabilities.env.cloud ?? capabilities.runStorage.get<string>(KEY);
}

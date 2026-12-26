// The aula-cloud install of a run. The hosted files of the run (the voice weights, the G2P of the language) come from
// it, not from aula's host. In a build on a server (`AULA_SERVER`), it is that server. In another run, it is the `cloud`
// field of the aula.json of the repository of the command: the CLI reads it one time, when the command starts
// (`startCloud`), and the downloads get it from there (`getCloud`). A run that no command started (a test) has none: its
// hosted files come from aula's host.

import type { Capabilities } from "@beff/diy";
import type { RunStorageCapability } from "aula-engine";
import type { SiteCapability } from "aula-project/program";

import type { EnvCapability } from "./capabilities.ts";

const KEY = "cloud";

/** Reads the `cloud` of the aula.json of `folder` (`cwd` is the working directory), and keeps it in
 * `runStorage`. A folder with no aula.json, or with an error in it, has none: the load of
 * the root gives that error. */
export function startCloud(
  capabilities: Capabilities<RunStorageCapability | SiteCapability>,
  cwd: string,
  folder: string,
): void {
  const declared = capabilities.site.repository(cwd, folder);
  capabilities.runStorage.set(KEY, declared._tag === "Right" ? declared.right?.cloud : null);
}

/** The aula-cloud install of the run: the server that builds, else that of `startCloud`, or null when the run has none. */
export function getCloud(capabilities: Capabilities<EnvCapability | RunStorageCapability>): string | null | undefined {
  return capabilities.env.cloud ?? capabilities.runStorage.get<string>(KEY);
}

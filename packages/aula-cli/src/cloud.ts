// The aula-cloud install of a run. The hosted files of the run (the voice weights, the G2P of the language) come from
// it, not from aula's host. In a build on a server (`AULA_SERVER`), it is that server. In another run, it is the `cloud`
// field of the aula.json of the repository of the command: the CLI reads it one time, when the command starts
// (`startCloud`), and the downloads get it from there (`getCloud`). A run that no command started (a test) has none: its
// hosted files come from aula's host.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability, settled } from "aula-engine";
import type { SiteCapability } from "aula-project/program";
import type { FsCapability } from "aula-voice/program";

import type { EnvCapability } from "./capabilities.ts";

const KEY = "cloud";

/** Reads the `cloud` of the aula.json of `folder` (`cwd` names the paths of its errors), kept in
 * `runStorage`. A folder with no aula.json, or with one that does not load, has none: the load of
 * the root gives that error. */
export function startCloud(
  capabilities: Capabilities<FsCapability | RunStorageCapability | SiteCapability>,
  cwd: string,
  folder: string,
): Promise<string | null | undefined> {
  return once(capabilities, KEY, async () => {
    const { getDeclaredRepositoryMemoized } = await import("aula-project/program");
    const declared = await settled(getDeclaredRepositoryMemoized(capabilities, cwd, folder));
    return declared._tag === "Right" ? declared.right?.cloud : null;
  });
}

/** The aula-cloud install of the run: the server that builds, else that of `startCloud`, or null when the run has none. */
export async function getCloud(
  capabilities: Capabilities<EnvCapability | RunStorageCapability>,
): Promise<string | null | undefined> {
  return capabilities.env.cloud ?? (await capabilities.runStorage.get<Promise<string | null | undefined>>(KEY));
}

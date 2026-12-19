// The aula-cloud install of a run: the `cloud` field of the aula.json of the repository of the command.
// The hosted files of the run (the voice weights, the taggers) come from it, not from aula's host.
// The CLI reads it one time, when the command starts (`startCloud`); the downloads of the main
// thread and each worker of the pool get it from there (`getCloud`). A run that no command started
// (a test) has none: its hosted files come from aula's host.

import type { Capabilities } from "@beff/diy";
import { type AssetsCapability, once, type RunStorageCapability, settled } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

const KEY = "cloud";

/** Reads the `cloud` of the aula.json of `folder` (`cwd` names the paths of its errors), kept in
 * `runStorage`. A folder with no aula.json, or with one that does not load, has none: the load of
 * the root gives that error. */
export function startCloud(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  cwd: string,
  folder: string,
): Promise<string | null | undefined> {
  return once(capabilities, KEY, async () => {
    const { getDeclaredRepositoryMemoized } = await import("aula-project/node");
    const declared = await settled(getDeclaredRepositoryMemoized(capabilities, cwd, folder));
    return declared._tag === "Right" ? declared.right?.cloud : null;
  });
}

/** The aula-cloud install of the run (`startCloud`), or null when the run has none. */
export function getCloud(capabilities: Capabilities<RunStorageCapability>): Promise<string | null | undefined> {
  return capabilities.runStorage.get<Promise<string | null | undefined>>(KEY) ?? Promise.resolve(null);
}

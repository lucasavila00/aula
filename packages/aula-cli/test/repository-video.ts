// The video `id` of a loaded repository, loaded through its bundle as `aula check` loads it, never a
// video folder.
import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { resolveChapters, type ResolvedVideo } from "@beff/aula";
import { type AssetsCapability, type Host, Problems, type RunStorageCapability } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { selectVideo, withRepository } from "../src/workspace-load.ts";
import type { RepositoryModulesCapability } from "../src/capabilities.ts";

/** The video `id` (or the one video) of the repository `folder`, with its chapters, and the host of its
 * files. */
export async function fixtureVideo(
  capabilities: Capabilities<AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability>,
  cwd: string,
  folder: string,
  id?: string | null | undefined,
): Promise<{ video: ResolvedVideo; host: Host }> {
  const found = await withRepository(
    capabilities,
    cwd,
    folder,
    false,
    {
      rules: true,
      folderLabel: path.relative(cwd, folder) || ".",
      command: "timeline",
      only: id,
      one: true,
    },
    async (built): Promise<{ _tag: "Right"; right: { video: ResolvedVideo; host: Host } }> => {
      const lazy = selectVideo(built);
      return { _tag: "Right", right: { video: await resolveChapters(lazy), host: built.host } };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

// Load fixture repositories through their bundles, as `aula check` does, for the dev-scripts tests.
import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { resolveChapters, type ResolvedVideo } from "@beff/aula";
import { type AssetsCapability, type Host, Problems, type RunStorageCapability } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { selectVideo, withRepository } from "../../aula-cli/src/workspace-load.ts";
import type { RepositoryModulesCapability } from "../../aula-cli/src/capabilities.ts";

/** The videos of the repository `folder`, with their chapters, and the host of its files. */
export async function fixtureVideos(
  capabilities: Capabilities<AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability>,
  cwd: string,
  folder: string,
  includeDrafts: boolean,
): Promise<{ videos: ResolvedVideo[]; host: Host }> {
  const found = await withRepository(
    capabilities,
    cwd,
    folder,
    includeDrafts,
    { rules: true, folderLabel: path.relative(cwd, folder) || "." },
    async (built): Promise<{ _tag: "Right"; right: { videos: ResolvedVideo[]; host: Host } }> => {
      const videos = await Promise.all(built.workspace.videos.map((video) => resolveChapters(video)));
      return { _tag: "Right", right: { videos, host: built.host } };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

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

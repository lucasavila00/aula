// Load fixture roots through their bundles, as `aula check` does, for the dev-scripts tests.
import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { recommendedVoice, resolveChapters, videoRun, type ResolvedVideo, type VideoInputs } from "@beff/aula";
import { type AssetsCapability, type Host, Problems, type RunStorageCapability, type TexCapability } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { selectVideo, withRoot } from "../../aula-cli/src/workspace-load.ts";

/** The videos of the root `folder`, with their chapters, and the host of its files. */
export async function fixtureVideos(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  cwd: string,
  folder: string,
  includeDrafts: boolean,
): Promise<{ videos: ResolvedVideo[]; host: Host }> {
  const found = await withRoot(
    capabilities,
    cwd,
    folder,
    includeDrafts,
    { rules: true, voice: recommendedVoice, notice: undefined, folderLabel: path.relative(cwd, folder) || "." },
    async (built): Promise<{ _tag: "Right"; right: { videos: ResolvedVideo[]; host: Host } }> => {
      await using run = await videoRun(capabilities);
      const videos = await Promise.all(built.workspace.videos.map((video) => resolveChapters(video)));
      return { _tag: "Right", right: { videos, host: built.host } };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

/** The video `id` (or the one video) of the root `folder`, with its chapters, and the host of its
 * files. */
export async function fixtureVideo(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  cwd: string,
  folder: string,
  id?: string | null | undefined,
  notice?: VideoInputs["notice"] | null | undefined,
): Promise<{ video: ResolvedVideo; host: Host }> {
  const found = await withRoot(
    capabilities,
    cwd,
    folder,
    false,
    { rules: true, voice: recommendedVoice, notice, folderLabel: path.relative(cwd, folder) || "." },
    async (built): Promise<{ _tag: "Right"; right: { video: ResolvedVideo; host: Host } }> => {
      const lazy = await selectVideo(capabilities, built, {
        command: "timeline",
        only: id == null ? undefined : id,
        includeDrafts: false,
        one: true,
      });
      return { _tag: "Right", right: { video: await resolveChapters(lazy), host: built.host } };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

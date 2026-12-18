// The video `id` of a loaded root, loaded through its bundle as `aula check` loads it, never a
// video folder.
import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { recommendedVoice, resolveChapters, type ResolvedVideo, type VideoInputs } from "@beff/aula";
import { type AssetsCapability, type Host, Problems, type RunStorageCapability, type TexCapability } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { selectVideo, withRoot } from "../src/workspace-load.ts";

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
    {
      rules: true,
      voice: recommendedVoice,
      notice,
      folderLabel: path.relative(cwd, folder) || ".",
    },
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

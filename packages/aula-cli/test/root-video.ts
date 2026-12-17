// The video `id` of a loaded root, as `--video <id>` picks it: a test loads the root that the
// `aula.json` declares (`loadEntry`) and selects its video by id, never a video folder.

import { resolveChapters, recommendedVoice, resolveVideos, type ResolvedVideo, videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { inputsOf, type LoadedEntry } from "aula-project/node";

/** The video `id` of `loaded`, resolved for the voice that it recommends and `notice`, with its
 * chapters. */
export async function videoOf(
  loaded: LoadedEntry,
  id: string,
  notice?: string | null | undefined,
): Promise<ResolvedVideo> {
  await using run = await videoRun(await nodeEngine());
  const { videos } = resolveVideos(loaded.entry, inputsOf(loaded, recommendedVoice, notice));
  const video = videos.find((each) => each.id === id);
  if (video == null) throw new Error(`the root has no video ${id}`);
  return await resolveChapters(video);
}

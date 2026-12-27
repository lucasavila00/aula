// The sentences of a site for the metadata file of `aula build --for-server` (docs/contracts/build-play.md): the host makes
// the speech of its prebuilt voices from them with `aula narrate`.

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  catalogVoice,
  getCatalogMemoized,
  type NarrationLanguage,
  Problems,
  type RunStorageCapability,
} from "aula-engine";
import type { BuildCue, BuildVideo } from "aula-engine/contract";
import type { LocalVideo } from "aula-project";
import { cueSentences, type NarratorCapability, projectScript } from "aula-voice";

interface Listed {
  /** The cache number of each voice that needs audio. */
  cacheNumbers: Record<string, number>;
  cues: BuildCue[];
  /** The link id and the voices of each video, by its id. */
  picks: Map<string, Pick<BuildVideo, "linkId" | "narrator" | "prebuiltVoices">>;
}

/** The sentences of the videos `projects` of a repository in `language`, and the voices of each video. */
export async function listCues(
  capabilities: Capabilities<AssetsCapability | NarratorCapability | RunStorageCapability>,
  language: NarrationLanguage,
  projects: readonly LocalVideo[],
): Promise<Listed> {
  const catalog = await getCatalogMemoized(capabilities);
  const cacheNumbers: Listed["cacheNumbers"] = {};
  const cues: Listed["cues"] = [];
  const picks: Listed["picks"] = new Map();
  for (const project of projects) {
    const { id, linkId, narrator, prebuiltVoices } = project;
    picks.set(id, { linkId, narrator, prebuiltVoices: [...prebuiltVoices] });
    for (const voice of prebuiltVoices) cacheNumbers[voice] = catalogVoice(catalog, voice).cache;
    const read = project.text();
    if (read._tag === "Left") throw new Problems(read.left);
    const script = await projectScript(capabilities, language, read.right);
    for (const [chapterNumber, spoken] of script.entries()) {
      for (const cue of spoken) cues.push({ video: id, chapterNumber, sentences: cueSentences(capabilities, cue) });
    }
  }
  return { cacheNumbers, picks, cues };
}

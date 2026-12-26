// The narrator of a project: the live voice of its language. A file of the voice that cannot be had is
// `voice-download`.

import type { NarrationLanguage, ResolvedVideo } from "@beff/aula";
import { definedAt, type Host, isError, type NarrationScript, Problems, type VideoText } from "aula-engine";
import type { Capabilities } from "@beff/diy";
import type { Narrator, NarratorCapability } from "./narrator.ts";

/** The narrator of `project` (`capabilities.narrator`), after its files are in the models folder. A file that
 * cannot be had is `voice-download` at the project's AulaVideo call. */
export async function projectNarrator(
  capabilities: Capabilities<NarratorCapability>,
  project: ResolvedVideo,
  host: Host,
): Promise<Narrator> {
  const files = await capabilities.narrator.files(project.language);
  if (files._tag === "Left") {
    const { file, line, col } = definedAt(project, host);
    const named = host.name(file);
    throw new Problems([named == null ? files.left : { ...files.left, location: { file: named, line, col } }]);
  }
  return capabilities.narrator.of(project.language);
}

/** The narration script of the written text `text` of a video in `language`. It throws the errors of the text. */
export async function projectScript(
  capabilities: Capabilities<NarratorCapability>,
  language: NarrationLanguage,
  text: VideoText,
): Promise<NarrationScript> {
  const { cues, lexicon, texts } = await capabilities.narrator.of(language).script(text);
  const errors = [...lexicon, ...texts.flat()].filter(isError);
  if (errors.length > 0) throw new Problems(errors);
  return cues;
}

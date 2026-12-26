// The narration script of a project.

import type { NarrationLanguage } from "@beff/aula";
import { isError, type NarrationScript, Problems, type VideoText } from "aula-engine";
import type { Capabilities } from "@beff/diy";
import type { NarratorCapability } from "./narrator.ts";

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

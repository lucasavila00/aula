// The estimated narration of a chapter, for the tests: with no narrator and no sound.
import type { Capabilities } from "@beff/diy";

import { type ChapterText, fault, getEngine, type Narration, type RunStorageCapability } from "../src/index.ts";
import type { NarrationLanguage } from "../src/generated/site.ts";
import type { NarratedVideo } from "../src/text.ts";

/** The estimated narration of chapter `chapter` of `project` (0 is the intro), from the written texts of its
 * chapters, the intro first, and with no narrator: at the rate of its language, in characters a second of that language's aula voice. */
export function estimateNarration(
  capabilities: Capabilities<RunStorageCapability>,
  project: {
    readonly theme: {
      readonly narration: Omit<NarratedVideo["theme"]["narration"], "lexicon">;
    };
    readonly language: NarrationLanguage;
  },
  texts: readonly ChapterText[],
  chapter: number,
): Narration {
  const { speakTitle, speakHeadings, paragraphPauseSeconds, sentencePauseSeconds } = project.theme.narration;
  const all = getEngine(capabilities).engine.estimateNarration(
    project.language,
    [...texts],
    speakTitle,
    speakHeadings,
    paragraphPauseSeconds,
    sentencePauseSeconds,
  );
  return all[chapter] ?? fault(`no text of chapter ${String(chapter)}`);
}

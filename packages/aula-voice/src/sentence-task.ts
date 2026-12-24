// The speech task of the player's worker pool (`aula-project`): one sentence of the narration, made by the
// narrator of the worker (one instance of the voice for each worker, loaded on its first sentence). A
// sentence gives the same samples on any worker and with any pool size.

import type { Capabilities, Capability } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import type { Sentence, SentenceSpeech } from "aula-engine";
import type { Narrators } from "./narrator.ts";

/** The narrators of the worker of a speech task: one for each voice, loaded on its first sentence. */
type NarratorCapability = Capability<"narrator", Pick<Narrators, "of">>;

/** One sentence, the voice that speaks it and the language of its video. */
export interface SpokenSentence {
  sentence: Sentence;
  voice: string;
  language: NarrationLanguage;
}

/** The speech of a sentence. */
export function speak(
  capabilities: Capabilities<NarratorCapability>,
  { sentence, voice, language }: SpokenSentence,
): Promise<SentenceSpeech> {
  return capabilities.narrator.of(voice, language).speak(sentence);
}

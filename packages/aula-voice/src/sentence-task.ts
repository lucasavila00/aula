// The speech task of the player's worker pool (`aula-project`): one sentence of the narration, made by the
// narrator of the worker (one copy of the model for each worker, loaded on its first sentence). A
// sentence gives the same samples on any worker and with any pool size.

import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import type { AssetsCapability, RunStorageCapability, Sentence, SentenceSpeech } from "aula-engine";

import { liveNarrator } from "./narrator.ts";

/** One sentence and the language of its video. */
export interface SpokenSentence {
  sentence: Sentence;
  language: NarrationLanguage;
}

/** The speech of a sentence. */
export function speak(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  { sentence, language }: SpokenSentence,
): Promise<SentenceSpeech> {
  return liveNarrator(capabilities, language).speak(sentence);
}

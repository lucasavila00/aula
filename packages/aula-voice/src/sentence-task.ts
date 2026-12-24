// The speech task of the player's worker pool (`aula-project`): one sentence of the narration, made by the
// narrator of the worker (one instance of the voice for each worker, loaded on its first sentence). A
// sentence gives the same samples on any worker and with any pool size.

import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import type { AssetsCapability, RunStorageCapability, Sentence, SentenceSpeech } from "aula-engine";

import { voiceNarrator } from "./narrator.ts";
import type { PhononCapability } from "./phonon.ts";

/** One sentence, the voice that speaks it and the language of its video. */
export interface SpokenSentence {
  sentence: Sentence;
  voice: string;
  language: NarrationLanguage;
}

/** The speech of a sentence. */
export function speak(
  capabilities: Capabilities<AssetsCapability | PhononCapability | RunStorageCapability>,
  { sentence, voice, language }: SpokenSentence,
): Promise<SentenceSpeech> {
  return voiceNarrator(capabilities, voice, language).speak(sentence);
}

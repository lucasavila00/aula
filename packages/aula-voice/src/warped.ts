// The speech of a voice that gives no word times (ADR 03): the voices of the speech server of aula-cloud.
// aula-voice speaks the same sentence (the reference), and the engine (`warpedSpeech`) maps the start of
// each word of the reference to the audio of the voice.

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  getEngineMemoized,
  type RunStorageCapability,
  type Sentence,
  type SentenceSpeech,
} from "aula-engine";

import type { Narrator } from "./narrator.ts";

/** The speech of `sentence`: `sound` gives the audio of its plain text, and `reference` the speech of
 * aula-voice. */
export async function warpedSpeech(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  sentence: Sentence,
  sound: (text: string) => Promise<Float32Array>,
  reference: Pick<Narrator, "speak">,
): Promise<SentenceSpeech> {
  const { tts } = await getEngineMemoized(capabilities);
  const audio = await sound(sentence.plain);
  return tts.warpedSpeech(audio, sentence.plain, await reference.speak(sentence));
}

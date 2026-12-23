// The speech of a voice that gives no word times (ADR 03): the Phonon voices, local and
// on aula-cloud. The voice speaks each sentence of the cue (`sound`), aula-voice speaks the same
// cue (the reference), and the engine (`warpedSpeech`) paces the sounds as for every voice and
// maps the start of each word of the reference to the speech of the voice. The start of each
// sentence is an anchor: it is exact in both sounds.

import type { Capabilities } from "@beff/diy";
import { type AssetsCapability, getCatalogMemoized, getEngineMemoized, type RunStorageCapability } from "aula-engine";

import { cueText, type Narrator, type Speech, type TextCue } from "./narrator.ts";

/** The speech of a cue: each sentence by `sound` (its `plain` words with one space, from
 * `sentenceTexts` of the engine), paced, and the start of each word from the speech of
 * `reference` by the warp (`warpedSpeech` of the engine). */
export async function warpedSpeech(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  words: readonly string[],
  text: TextCue,
  sound: (text: string) => Promise<Float32Array>,
  reference: Pick<Narrator, "speak">,
): Promise<Speech> {
  // The engine has the sentences and paces the speech.
  const { tts } = await getEngineMemoized(capabilities);
  const { sampleRate } = await getCatalogMemoized(capabilities);
  const cue = cueText(text.plain, text);
  const sounds = await Promise.all(tts.sentenceTexts(cue).map((sentence) => sound(sentence)));
  const said = await reference.speak(words, text);
  const { samples, seconds, clock } = tts.warpedSpeech(sounds, cue, {
    samples: said.samples,
    clock: {
      samples: said.samples.length,
      words: said.words,
      ...(said.sentences == null ? {} : { sentences: said.sentences }),
      ...(said.sounds == null ? {} : { sounds: said.sounds }),
    },
  });
  return {
    samples,
    sampleRate,
    seconds,
    words: clock.words,
    sentences: clock.sentences,
    sounds: clock.sounds,
  };
}

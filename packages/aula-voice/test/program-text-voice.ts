// `@beff/aula-voice/test`: the voice of a page that speaks a text, with no worker, for the tests that compare it with the `aula`
// program. The files of the voice come from the asset cache.
import { readFile } from "node:fs/promises";

import { hostedFile } from "aula-engine/test";

import type { SpeakOptions, VoiceOptions } from "../src/generated/text-voice.ts";
import { TextVoice } from "../src/text-voice.ts";
import { voiceExports } from "../src/voice-module.ts";

const MODULE = new URL("../src/generated/text-voice.wasm", import.meta.url);

/** The voice of `options`, in this program. */
async function openedVoice(options: VoiceOptions): Promise<TextVoice> {
  const exports = await voiceExports(await WebAssembly.compile(await readFile(MODULE)));
  const opened = await TextVoice.open(exports, options, ({ url }) =>
    hostedFile({ key: url.slice(url.indexOf("/aula-cdn/") + "/aula-cdn/".length) }),
  );
  if (opened._tag === "Left") throw new Error(opened.left);
  return opened.right;
}

/** The voice of `options`: the samples of each sentence of a text, 48,000 a second. */
export async function textVoice(options: VoiceOptions) {
  const voice = await openedVoice(options);
  let texts = 0;
  return (text: string, how: SpeakOptions): Float32Array[] => {
    const id = ++texts;
    const sentences: Float32Array[] = [];
    for (let count = 1; sentences.length < count;) {
      const spoken = voice.speak(id, { text, options: how }, sentences.length);
      if (spoken._tag === "Left") throw new Error(spoken.left);
      count = spoken.right.sentences;
      sentences.push(spoken.right.samples);
    }
    return sentences;
  };
}

/** The speech of the sentence `text` as a piece of a sound, from any sample of it: its samples, and its bytes from the sample `start`. */
export async function speechPiece(text: string) {
  const voice = await openedVoice({ language: "en" });
  const spoken = voice.speak(1, { text, options: {} }, 0);
  if (spoken._tag === "Left") throw new Error(spoken.left);
  return { length: spoken.right.samples.length, bytes: (start: number) => voice.pack(start) };
}

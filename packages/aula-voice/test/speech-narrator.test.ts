// The kept speech of `speechNarrator` (#1365): `speak` makes the speech of a sentence once, and gives a copy.
import { expect, test } from "vitest";
import type { SentenceSpeech } from "aula-engine";

import { speechNarrator } from "../src/speech-narrator.ts";

const speech: SentenceSpeech = { samples: new Float32Array(4800).fill(0.25), words: Uint32Array.of(0, 2400) };

const buffers = ({ samples, words }: SentenceSpeech): ArrayBuffer[] =>
  [samples.buffer, words.buffer].filter((buffer) => buffer instanceof ArrayBuffer);

test("speak makes a sentence once and copies every buffer, so a caller can transfer each speech", async () => {
  let calls = 0;
  const narrator = speechNarrator(
    () => {
      calls += 1;
      return Promise.resolve(speech);
    },
    () => Promise.reject(new Error("no time is asked")),
  );
  const sentence = { words: ["Hi", "you."], plain: "Hi you." };
  const first = await narrator.speak(sentence);
  structuredClone(first, { transfer: buffers(first) });
  expect(buffers(first).map((buffer) => buffer.byteLength)).toEqual([0, 0]);
  const second = await narrator.speak(sentence);
  expect(second).toEqual(speech);
  expect(() => structuredClone(second, { transfer: buffers(second) })).not.toThrow();
  expect(calls).toBe(1);
});

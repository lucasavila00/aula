// The kept speech of `speechNarrator` (#1365): `speak`, `time` and `tryTime` of one cue make its
// speech once, and a `no-speech` is returned by `tryTime` and thrown by `speak` and `time`.
import { expect, test } from "vitest";

import { speechNarrator, timingOf } from "../src/speech-narrator.ts";
import type { Speech } from "../src/narrator.ts";

const speech: Speech = {
  samples: new Float32Array(4800).fill(0.25),
  sampleRate: 24_000,
  seconds: 0.2,
  words: Uint32Array.of(0, 2400),
  sentences: Uint32Array.of(0),
  sounds: Uint32Array.of(0),
  spoken: 2,
};

const buffers = (said: Speech): ArrayBuffer[] =>
  [said.samples, said.words, said.sentences, said.sounds].flatMap((array) => {
    const buffer = array?.buffer;
    return buffer instanceof ArrayBuffer ? [buffer] : [];
  });

test("tryTime and then speak of the same cue call make once", async () => {
  const words = ["Hi", "you."];
  const text = { plain: words, sentences: [0], sentencePause: 0 };
  let calls = 0;
  const narrator = speechNarrator(
    async () => {
      calls += 1;
      return { _tag: "Right" as const, right: speech };
    },
    async () => ({ tag: "timing" as const, val: timingOf(speech) }),
  );
  expect(await narrator.tryTime(words, text)).toEqual({ tag: "timing", val: timingOf(speech) });
  const spoken = await narrator.speak(words, text);
  expect(spoken.samples).toEqual(speech.samples);
  expect(await narrator.time(words, text)).toEqual(timingOf(speech));
  expect(calls).toBe(1);
});

test("speak copies every buffer, so a caller can transfer each speech and speak again", async () => {
  const narrator = speechNarrator(
    async () => ({ _tag: "Right" as const, right: speech }),
    async () => ({ tag: "timing" as const, val: timingOf(speech) }),
  );
  const words = ["Hi", "you."];
  const text = { plain: words, sentences: [0], sentencePause: 0 };
  const first = await narrator.speak(words, text);
  structuredClone(first, { transfer: buffers(first) });
  expect(buffers(first).every((buffer) => buffer.byteLength === 0)).toBe(true);
  expect(speech.words?.buffer.byteLength).toBeGreaterThan(0);
  const second = await narrator.speak(words, text);
  expect(second.samples).toEqual(speech.samples);
  expect(second.words).toEqual(speech.words);
  expect(second.sentences).toEqual(speech.sentences);
  expect(second.sounds).toEqual(speech.sounds);
  expect(() => structuredClone(second, { transfer: buffers(second) })).not.toThrow();
});

test("a no-speech is returned by tryTime and thrown by speak and time", async () => {
  let calls = 0;
  const narrator = speechNarrator(
    async () => {
      calls += 1;
      return { _tag: "Left" as const, left: "no-spoken" as const };
    },
    async () => ({ tag: "no-speech" as const, val: "no-spoken" as const }),
  );
  const text = { plain: ["."], sentences: [0], sentencePause: 0 };
  await expect(narrator.tryTime(["."], text)).resolves.toEqual({ tag: "no-speech", val: "no-spoken" });
  await expect(narrator.speak(["."], text)).rejects.toThrow('Nothing to say: "." has no spoken sounds');
  await expect(narrator.time(["."], text)).rejects.toThrow('Nothing to say: "." has no spoken sounds');
  expect(calls).toBe(1);
});

test("a no-phonemes no-speech makes speak throw with its message", async () => {
  const narrator = speechNarrator(
    async () => ({ _tag: "Left" as const, left: "no-phonemes" as const }),
    async () => ({ tag: "no-speech" as const, val: "no-phonemes" as const }),
  );
  await expect(narrator.speak([], { plain: [], sentences: [0], sentencePause: 0 })).rejects.toThrow(
    'Nothing to say: "" has no phonemes',
  );
});

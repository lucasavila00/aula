// The kept speech of `speechNarrator` (#1365): `speak`, `time` and `tryTime` of one cue make its
// speech once, and a `Left` is returned by `tryTime` and thrown by `speak` and `time`.
import { expect, test } from "vitest";

import { speechNarrator, timingOf } from "../src/speech-narrator.ts";
import { InMemoryRunStorage, runStorageCapabilities } from "../src/run-storage.ts";
import type { Speech } from "../src/tokens.ts";

const storage = runStorageCapabilities(new InMemoryRunStorage());

const speech: Speech = {
  samples: new Float32Array(4800).fill(0.25),
  sampleRate: 24_000,
  words: [
    { text: "Hi", start: 0, end: 0.1 },
    { text: "you.", start: 0.1, end: 0.2 },
  ],
  sentences: [0],
  spoken: 2,
};

test("tryTime and then speak of the same cue call make once", async () => {
  const words = ["Hi", "you."];
  const text = { plain: words, sentences: [0], sentencePause: 0 };
  let calls = 0;
  const narrator = speechNarrator(
    async () => {
      calls += 1;
      return { _tag: "Right" as const, right: speech };
    },
    async () => ({ _tag: "Right" as const, right: timingOf(speech) }),
  );
  expect(await narrator.tryTime(storage, words, text)).toEqual({ _tag: "Right", right: timingOf(speech) });
  const spoken = await narrator.speak(words, text);
  expect(spoken.samples).toEqual(speech.samples);
  expect(await narrator.time(words, text)).toEqual(timingOf(speech));
  expect(calls).toBe(1);
});

test("a Left is returned by tryTime and thrown by speak and time", async () => {
  let calls = 0;
  const narrator = speechNarrator(
    async () => {
      calls += 1;
      return { _tag: "Left" as const, left: "no-spoken" as const };
    },
    async () => ({ _tag: "Left" as const, left: "no-spoken" as const }),
  );
  const text = { plain: ["."], sentences: [0], sentencePause: 0 };
  await expect(narrator.tryTime(storage, ["."], text)).resolves.toEqual({ _tag: "Left", left: "no-spoken" });
  await expect(narrator.speak(["."], text)).rejects.toThrow('Nothing to say: "." has no spoken sounds');
  await expect(narrator.time(["."], text)).rejects.toThrow('Nothing to say: "." has no spoken sounds');
  expect(calls).toBe(1);
});

test("a Left no-phonemes is thrown with its message by speak", async () => {
  const narrator = speechNarrator(
    async () => ({ _tag: "Left" as const, left: "no-phonemes" as const }),
    async () => ({ _tag: "Left" as const, left: "no-phonemes" as const }),
  );
  await expect(narrator.speak([], { plain: [], sentences: [0], sentencePause: 0 })).rejects.toThrow(
    'Nothing to say: "" has no phonemes',
  );
});

/** The words and the text of a cue of two words: `word`, then "you.". */
const cue = (word: string) => [[word, "you."], { plain: [word, "you."], sentences: [0], sentencePause: 0 }] as const;

test("with a clock: the first speech has no work, the second has the seconds of its make, and the same cue again has none (#1394)", async () => {
  let clock = 0;
  const narrator = speechNarrator(
    async () => {
      clock += 1500;
      return { _tag: "Right" as const, right: speech };
    },
    async () => ({ _tag: "Right" as const, right: timingOf(speech) }),
    () => clock,
  );
  const first = await narrator.speak(...cue("Hi"));
  expect(first.work).toBeUndefined();
  const second = await narrator.speak(...cue("Hello"));
  expect(second.work).toEqual({ seconds: 1.5 });
  const again = await narrator.speak(...cue("Hello"));
  expect(again.work).toBeUndefined();
});

test("with no clock, no speech has work", async () => {
  const narrator = speechNarrator(
    async () => ({ _tag: "Right" as const, right: speech }),
    async () => ({ _tag: "Right" as const, right: timingOf(speech) }),
  );
  await narrator.speak(["Hi", "you."], { plain: ["Hi", "you."], sentences: [0], sentencePause: 0 });
  const second = await narrator.speak(["Yo", "you."], { plain: ["Yo", "you."], sentences: [0], sentencePause: 0 });
  expect(second.work).toBeUndefined();
});

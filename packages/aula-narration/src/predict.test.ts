import { expect, test } from "vitest";

import type { Voice } from "./kokoro.ts";
import { time } from "./predict.ts";

const voice: Voice = {
  vocab: new Map([...["a", "b", " ", ".", ","].entries()].map(([i, p]) => [p, i + 1])),
  styles: new Float32Array(512 * 256),
};
const words: Record<string, string> = { one: "aa,", two: "bb." };
const phonemize = (text: string): Promise<string> =>
  Promise.resolve(
    text
      .split(" ")
      .map((w) => words[w] ?? "")
      .join(" "),
  );

test("time gives the length and the word times from the durations, with no audio", async () => {
  const seen: number[][] = [];
  // Each token lasts 20 frames (0.5 s), and the pads 8.
  const timing = await time(
    voice,
    (ids) => {
      seen.push([...ids]);
      return Promise.resolve(ids.map((id) => (id === 0 ? 8 : 20)));
    },
    phonemize,
    "one two",
    1,
  );
  expect({ seen, timing }).toMatchInlineSnapshot(`
    {
      "seen": [
        [
          0,
          1,
          1,
          5,
          3,
          2,
          2,
          4,
          0,
        ],
      ],
      "timing": {
        "sampleRate": 24000,
        "samples": 75600,
        "words": [
          {
            "char": 0,
            "end": 1.57,
            "start": 0.07,
            "text": "one",
          },
          {
            "char": 4,
            "end": 3.15,
            "start": 2.07,
            "text": "two",
          },
        ],
      },
    }
  `);
});

test("a text with no phonemes takes no time", async () => {
  const timing = await time(voice, () => Promise.reject(new Error("no run")), phonemize, "?", 1);
  expect(timing.samples).toBe(0);
});

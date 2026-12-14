import { expect, test } from "vitest";

import { loadEngine } from "@beff/aula-core/run";
import { type Narration, words as wordsOf } from "@beff/aula-core/text";

import { captionTexts, delayNarration, formatSrtTime, srtText, subtitlesOf, type Subtitle } from "../src/srt.ts";

/** A narration of one cue at 10 samples a second. */
const cue = (text: string, words: { text: string; startFrame: number }[], endFrame: number): Narration => ({
  sampleRate: 10,
  endFrame,
  cues: [
    {
      text,
      startFrame: 0,
      speechStartFrame: words[0]?.startFrame ?? 0,
      endFrame,
      words,
      sentences: [],
    },
  ],
});

test("formatSrtTime floors to the millisecond", () => {
  expect(formatSrtTime(0)).toBe("00:00:00,000");
  expect(formatSrtTime(1.2349)).toBe("00:00:01,234");
  expect(formatSrtTime(3661.5)).toBe("01:01:01,500");
});

test("one cue gives one block with next-word ends", () => {
  const narration = cue(
    "Hello world.",
    [
      { text: "Hello", startFrame: 0 },
      { text: "world.", startFrame: 5 },
    ],
    10,
  );
  expect(subtitlesOf(narration)).toEqual([
    {
      start: 0,
      end: 1,
      text: "Hello world.",
      words: [
        { text: "Hello", start: 0 },
        { text: "world.", start: 0.5 },
      ],
    },
  ]);
});

test("two cues give two blocks", () => {
  const narration: Narration = {
    sampleRate: 10,
    endFrame: 20,
    cues: [
      {
        text: "One.",
        startFrame: 0,
        speechStartFrame: 0,
        endFrame: 5,
        sentences: [],
        words: [{ text: "One.", startFrame: 0 }],
      },
      {
        text: "Two.",
        startFrame: 10,
        speechStartFrame: 10,
        endFrame: 15,
        sentences: [],
        words: [{ text: "Two.", startFrame: 10 }],
      },
    ],
  };
  expect(subtitlesOf(narration)).toEqual([
    { start: 0, end: 0.5, text: "One.", words: [{ text: "One.", start: 0 }] },
    { start: 1, end: 1.5, text: "Two.", words: [{ text: "Two.", start: 1 }] },
  ]);
});

test("a wait shifts the word times", () => {
  const before = cue("Later.", [{ text: "Later.", startFrame: 5 }], 10);
  const delayed = delayNarration(before, [{ sample: 0, samples: 20 }]);
  expect(delayed.cues[0]?.words[0]?.startFrame).toBe(25);
  expect(subtitlesOf(delayed)).toEqual([
    { start: 2.5, end: 3, text: "Later.", words: [{ text: "Later.", start: 2.5 }] },
  ]);
});

test("a long sentence splits at a soft break into two lines", () => {
  const words = [
    { text: "Alpha,", startFrame: 0 },
    { text: "bravo,", startFrame: 2 },
    { text: "charlie,", startFrame: 4 },
    { text: "delta,", startFrame: 6 },
    { text: "echo,", startFrame: 8 },
    { text: "foxtrot,", startFrame: 10 },
    { text: "golf.", startFrame: 12 },
  ];
  const narration = cue(words.map((w) => w.text).join(" "), words, 14);
  const [block] = subtitlesOf(narration);
  expect(block?.text.split("\n")).toHaveLength(2);
  expect(block?.text.split("\n").every((line) => line.length <= 42)).toBe(true);
  expect(block?.text).toContain("\n");
  // The words of the block are its written words, one each, with the start of each, across the
  // line break.
  expect(block?.words).toEqual(words.map((w) => ({ text: w.text, start: w.startFrame / 10 })));
});

test("a sentence end starts a new block, and each block has only its own words", () => {
  const narration = cue(
    "It runs. Then stops.",
    [
      { text: "It", startFrame: 0 },
      { text: "runs.", startFrame: 2 },
      { text: "Then", startFrame: 5 },
      { text: "stops.", startFrame: 7 },
    ],
    10,
  );
  expect(subtitlesOf(narration).map((b) => b.words)).toEqual([
    [
      { text: "It", start: 0 },
      { text: "runs.", start: 0.2 },
    ],
    [
      { text: "Then", start: 0.5 },
      { text: "stops.", start: 0.7 },
    ],
  ]);
});

test("a pronounce-style written word keeps its written form", () => {
  const narration = cue(
    "The file is 4 GB.",
    [
      { text: "The", startFrame: 0 },
      { text: "file", startFrame: 1 },
      { text: "is", startFrame: 2 },
      { text: "4", startFrame: 3 },
      { text: "GB.", startFrame: 4 },
    ],
    6,
  );
  expect(subtitlesOf(narration)[0]?.text).toBe("The file is 4 GB.");
  expect(subtitlesOf(narration)[0]?.words.map((w) => w.text)).toEqual(["The", "file", "is", "4", "GB."]);
});

test("a cue with no words gives no subtitles", () => {
  const narration = cue("Estimate.", [], 10);
  expect(subtitlesOf(narration)).toEqual([]);
});

test("srtText indexes from 1 and uses blank lines", () => {
  const subs: Subtitle[] = [
    { start: 0, end: 0.5, text: "One.", words: [{ text: "One.", start: 0 }] },
    {
      start: 1,
      end: 1.5,
      text: "Two\nlines.",
      words: [
        { text: "Two", start: 1 },
        { text: "lines.", start: 1.25 },
      ],
    },
  ];
  expect(srtText(subs)).toMatchInlineSnapshot(`
    "1
    00:00:00,000 --> 00:00:00,500
    One.

    2
    00:00:01,000 --> 00:00:01,500
    Two
    lines.

    "
  `);
});

test("an earlier block ends 1 ms before the next start when cues overlap", () => {
  // First cue's endFrame is after the second cue's first word start.
  const fixed = subtitlesOf({
    sampleRate: 10,
    endFrame: 30,
    cues: [
      {
        text: "Hi.",
        startFrame: 0,
        speechStartFrame: 0,
        endFrame: 15,
        sentences: [],
        words: [{ text: "Hi.", startFrame: 0 }],
      },
      {
        text: "There.",
        startFrame: 10,
        speechStartFrame: 10,
        endFrame: 20,
        sentences: [],
        words: [{ text: "There.", startFrame: 10 }],
      },
    ],
  });
  expect(fixed).toEqual([
    { start: 0, end: 0.999, text: "Hi.", words: [{ text: "Hi.", start: 0 }] },
    { start: 1, end: 2, text: "There.", words: [{ text: "There.", start: 1 }] },
  ]);
});

test("captionTexts gives the text and the words of the blocks of a narration of the same cues", async () => {
  await loadEngine();
  const texts = [
    "Hello world.",
    "The build makes the speech of each cue, then draws the chapter; the player waits for it, and the captions follow the words. A short one!",
    "One, two, three, four, five, six, seven, eight, nine, ten, eleven, twelve, thirteen, fourteen.",
  ];
  // Each written word of a cue at its own frame: the times do not change the blocks.
  let frame = 0;
  const cues = texts.map((text) => {
    const startFrame = frame;
    const timed = wordsOf(text).map((word) => ({ text: word, startFrame: frame++ }));
    return { text, startFrame, speechStartFrame: startFrame, endFrame: frame, words: timed, sentences: [] };
  });
  const narration: Narration = { sampleRate: 10, endFrame: frame, cues };
  const blocks = subtitlesOf(narration);
  expect(blocks.length).toBeGreaterThan(texts.length);
  expect(captionTexts(texts.map((text) => ({ text })))).toEqual(
    blocks.map((block) => ({ text: block.text, words: block.words.map((w) => w.text) })),
  );
});

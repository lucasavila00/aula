// The pauses that the viewer hears (#1009): two paragraphs of two sentences each, spoken by the aula program with the
// default pauses, each speech at its place in the engine's narration of the chapter (no music, no waits). The
// silences are measured in the audio: a 10 ms frame is sound when its RMS level is above -50 dBFS: the quiet
// end of a word is speech too, and the engine ends a sentence at that level. Between the paragraphs the pause
// is 2.0 s, and between the sentences of a paragraph 1.0 s. A chapter with a silent card starts with
// 1.9 s of silence and the time to read the card, and a chapter ends with 1.0 s. The engine starts a sentence at -40 dBFS, and a
// soft first sound is a little above -50 dBFS before that, so a pause can be some frames of the scan shorter
// (the test hears 1.00, 1.99 and 0.98 s).

import path from "node:path";

import { Lazy, stackFrames, videoText } from "aula-engine";
import { AulaChapter, paragraph, say } from "@beff/aula";
import { readChapter, videoRun } from "@beff/aula/commands";
import { expect, test } from "vitest";

import { programSpeech } from "@beff/aula-cli/test/program-voice";
import { resolvedVideo, textOf } from "@beff/aula/test";
import { spokenSamples } from "./test-inputs.ts";
import { cueSpeech, narratedChapter, narrationScript, pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The silences between sounds of `samples` at `rate`, in seconds, of `shortest` or more: each run
 * of 10 ms frames at or below -50 dBFS RMS between two frames above it. */
function silences(samples: Float32Array, rate: number, shortest: number): number[] {
  const frame = Math.round(rate / 100);
  const threshold = 10 ** (-50 / 20);
  const loud: boolean[] = [];
  for (let at = 0; at + frame <= samples.length; at += frame) {
    let power = 0;
    for (let i = at; i < at + frame; i++) power += (samples[i] ?? 0) ** 2;
    loud.push(Math.sqrt(power / frame) > threshold);
  }
  const out: number[] = [];
  let run = 0;
  for (const [i, sound] of loud.entries()) {
    if (sound) {
      // A run of silence after a sound: not the silence before the first sound.
      if (i > run && run / 100 >= shortest) out.push(run / 100);
      run = 0;
    } else run++;
  }
  return out;
}

const host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (name: string) => path.basename(name),
  exists: () => true,
};

/** The cues of the chapters of a video with silent headings, each with the paragraphs of `timelines`. */
async function cuesOf(timelines: AulaChapter["timeline"][]) {
  const chapters = timelines.map((timeline, i) =>
    AulaChapter({ id: `banks-${String(i)}`, heading: say`Banks`, metaphor: "a vault", ambientMotion: "off", timeline }),
  );
  const project = await resolvedVideo({ title: "Banks", theme: { narration: { speakHeadings: false } }, chapters });
  const read = chapters.map((_, i) => {
    const { value } = readChapter(project, i + 1, { host });
    if (value == null) throw new Error("the chapter did not read");
    return value;
  });
  return narrationScript("en", videoText(project, [textOf(project, 0), ...read], host)).slice(1);
}

/** The two paragraphs of the test, two sentences each, with the default pauses. */
async function paragraphs() {
  const timeline = () => [
    paragraph({}, {}),
    say`The bank keeps a part of the money.`,
    say`It lends the rest to other people.`,
    paragraph({}, {}),
    say`A loan becomes a new deposit.`,
    say`So the money supply grows.`,
  ];
  // Without the heading: the pause after the first is the pause between paragraphs.
  const [cues = []] = await cuesOf([timeline]);
  return cues.slice(1);
}

/** The cues of two chapters with one sentence each. */
const twoChapters = () =>
  cuesOf([
    () => [paragraph({}, {}), say`The bank keeps the money safe.`],
    () => [paragraph({}, {}), say`A loan becomes a new deposit.`],
  ]);

test("the pauses that the viewer hears are the set pauses", { tags: ["program"], timeout: 10_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  await using _lazies = Lazy.scope();
  const cues = await paragraphs();
  expect(cues.map((cue) => [cue.sentences.length, cue.sentencePause])).toEqual([
    [2, 1],
    [2, 1],
  ]);
  expect(cues[0]?.pause).toBe(2);
  const speak = await programSpeech("en", cues);
  const speeches = await Promise.all(cues.map((cue) => cueSpeech(cue, speak)));
  const chapter = narratedChapter(cues, speeches);
  const samples = spokenSamples(chapter);
  const { sampleRate } = chapter.narration;
  const heard = silences(samples, sampleRate, 0.6);
  console.log(`pauses: the viewer hears ${heard.map((s) => s.toFixed(2)).join(", ")} s`);
  expect(heard).toHaveLength(3);
  for (const [i, set] of [1, 2, 1].entries()) expect(Math.abs((heard[i] ?? 0) - set)).toBeLessThan(0.035);
});

test(
  "the card of a chapter is silent for 1.9 s and the time to read it, 1 s after the chapter before",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    await using _lazies = Lazy.scope();
    const chapters = await twoChapters();
    const speak = await programSpeech("en", chapters.flat());
    const sounds: Float32Array[] = [];
    for (const cues of chapters) {
      const made = narratedChapter(cues, await Promise.all(cues.map((cue) => cueSpeech(cue, speak))));
      expect(made.narration.cues.map((cue) => cue.words.length)).toEqual([0, 6]);
      sounds.push(spokenSamples(made));
    }
    // A short sound before the first chapter: `silences` starts at a sound.
    const all = [new Float32Array(480).fill(0.5), ...sounds].flatMap((samples) => [...samples]);
    const heard = silences(Float32Array.from(all), 48_000, 0.6);
    console.log(`cards: the viewer hears ${heard.map((s) => s.toFixed(2)).join(", ")} s`);
    expect(heard).toHaveLength(2);
    const [one = 0, two = 0] = chapters.map(([card]) => card?.readSeconds ?? 0);
    expect(Math.min(one, two)).toBeGreaterThan(0.6);
    for (const [i, set] of [1.9 + one, 2.9 + two].entries())
      expect(Math.abs((heard[i] ?? 0) - set)).toBeLessThan(0.035);
  },
);

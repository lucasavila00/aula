// The pauses that the viewer hears (#1009): two paragraphs of two sentences each, spoken by the aula program with the
// default pauses, each speech at its place in the engine's narration of the chapter (no music, no waits). The
// silences are measured in the audio, at the two levels where the engine finds the sound of a sentence
// (crates/aula-script/src/pace.rs): a sound ends at its last 10 ms above -50 dBFS, because the quiet end of a word is
// speech too, and it starts at its first 10 ms above -40 dBFS. So a soft first sound does not change the length of a
// silence. Between the paragraphs the pause is 2.0 s, and between the sentences of a paragraph 1.0 s. A chapter with a
// silent card starts with 1.9 s of silence and the time to read the card, and a chapter ends with 1.0 s.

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

/** The samples of a second. */
const RATE = 48_000;
/** The samples of a window of 10 ms, as the engine reads the level. */
const WINDOW = RATE / 100;
/** The windows of the engine come one after the other, and those of the test start at each millisecond. The last sounds of a word
 * can stay near -50 dBFS for 0.1 s, as the /f/ of "safe" does: with windows one after the other, the place of the first one would
 * then move the end of the word by many windows. */
const STEP = RATE / 1000;
/** The most seconds between a pause and its silence in the audio: at each of its two ends, a window of the test can be one window
 * away from that of the engine. */
const TWO_WINDOWS = (2 * WINDOW) / RATE;
/** The RMS levels where a sound ends and where it starts. */
const [END, START] = [10 ** (-50 / 20), 10 ** (-40 / 20)];

/** The silences between the sounds of `samples`, in seconds: each one has 0.6 s or more at or below -50 dBFS, and it goes on to
 * the first window above -40 dBFS. */
function silences(samples: Float32Array): number[] {
  const out: number[] = [];
  // Where the last sound ends: null before the first one.
  let end: number | null | undefined = null;
  for (let at = 0; at + WINDOW <= samples.length; at += STEP) {
    let power = 0;
    for (let i = at; i < at + WINDOW; i++) power += (samples[i] ?? 0) ** 2;
    const level = Math.sqrt(power / WINDOW);
    const silence = end == null ? 0 : (at - end) / RATE;
    const long = silence >= 0.6;
    if (level <= (long ? START : END)) continue;
    if (long) out.push(silence);
    end = at + WINDOW;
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
  const heard = silences(samples);
  console.log(`pauses: the viewer hears ${heard.map((s) => s.toFixed(3)).join(", ")} s`);
  expect(heard).toHaveLength(3);
  for (const [i, set] of [1, 2, 1].entries()) expect(Math.abs((heard[i] ?? 0) - set)).toBeLessThanOrEqual(TWO_WINDOWS);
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
    const all = [new Float32Array(WINDOW).fill(0.5), ...sounds].flatMap((samples) => [...samples]);
    const heard = silences(Float32Array.from(all));
    console.log(`cards: the viewer hears ${heard.map((s) => s.toFixed(3)).join(", ")} s`);
    expect(heard).toHaveLength(2);
    const [one = 0, two = 0] = chapters.map(([card]) => card?.readSeconds ?? 0);
    expect(Math.min(one, two)).toBeGreaterThan(0.6);
    for (const [i, set] of [1.9 + one, 2.9 + two].entries())
      expect(Math.abs((heard[i] ?? 0) - set)).toBeLessThanOrEqual(TWO_WINDOWS);
  },
);

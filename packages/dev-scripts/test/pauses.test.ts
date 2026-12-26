// The pauses that the viewer hears (#1009): two paragraphs of two sentences each, spoken by
// aula-voice with the default pauses, each speech at its place in the
// engine's narration of the chapter (no music, no waits). The silences are measured in the audio: a 10 ms frame is sound when its RMS
// level is above -50 dBFS. The level is low because the quiet end of a word is speech too: the last sound of a
// sentence can fall below -40 dBFS up to 0.13 s before its end. Between the paragraphs the pause is 2.0 s, and between
// the sentences of a paragraph 1.0 s, within 40 ms: the engine knows the end of a sentence from the lengths of its
// tokens, and the sound does not end exactly there (the test hears 1.01, 2.04 and 0.99 s).
//
// It gets the models as the CLI does (assets.ts: the asset cache, downloaded on first use). It
// runs the models. `pnpm test` runs it with the narration tests.

import path from "node:path";

import { Lazy, narrationScript, stackFrames } from "aula-engine";
import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, readChapter, say, videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { narrateScript, liveNarrator } from "aula-voice";
import { sharedStorage, voiceBag } from "../assets.ts";
import { lazy, resolvedVideo, spokenSamples } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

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

/** The two paragraphs of the test, two sentences each, with the default pauses. */
async function paragraphs() {
  const host = {
    frames: (made: Error) => stackFrames(tested, made),
    name: (name: string) => path.basename(name),
    exists: () => true,
  };
  const chapter = AulaChapter({
    id: "banks",
    heading: say`Banks`,
    metaphor: "a vault",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`The bank keeps a part of the money. It lends the rest to other people.`,
      paragraph({}, {}),
      say`A loan becomes a new deposit. So the money supply grows.`,
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "banks",
      music: false,
      title: say`Banks`,
      chapters: [lazy(chapter)],
    }),
    "en",
  );
  const read = readChapter(project, 1, { host });
  if (read.value == null) throw new Error("the chapter did not read");
  // The two paragraph cues, without the heading: the pause after the first is the pause between
  // paragraphs.
  return (narrationScript(tested, project, [read.value])[1] ?? []).slice(1);
}

test("the pauses that the viewer hears are the set pauses", { timeout: 600_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  await using _lazies = Lazy.scope();
  const cues = await paragraphs();
  expect(cues.map((cue) => [cue.sentences.length, cue.sentencePause])).toEqual([
    [2, 1],
    [2, 1],
  ]);
  expect(cues[0]?.pause).toBe(2);
  const narrator = liveNarrator(voiceBag(sharedStorage), "en");
  const chapters = await narrateScript(
    tested,
    (sentence) => narrator.speak(sentence),
    [cues],
    () => undefined,
  );
  const [chapter] = chapters;
  if (!chapter) throw new Error("no chapter");
  const samples = spokenSamples(chapter);
  const { sampleRate } = chapter.narration;
  const heard = silences(samples, sampleRate, 0.6);
  console.log(`pauses: the viewer hears ${heard.map((s) => s.toFixed(2)).join(", ")} s`);
  expect(heard).toHaveLength(3);
  for (const [i, set] of [1, 2, 1].entries()) expect(Math.abs((heard[i] ?? 0) - set)).toBeLessThan(0.045);
});

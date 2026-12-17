// The pauses that the viewer hears (#1009): two paragraphs of two sentences each, spoken by
// aula-voice and by one Phonon voice with the default pauses, each speech at its place in the
// engine's narration of the chapter (no music, no waits). The silences are measured in the audio: a 10 ms frame is sound when its RMS
// level is above -40 dBFS. Between the paragraphs the pause is 2.0 s, and between the sentences of
// a paragraph 1.0 s, within 20 ms (one frame of the scan at each end) for each voice.
//
// It gets the models as the CLI does (assets.ts: the asset cache, downloaded on first use). It
// runs the models. `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import {
  getG2pMemoized,
  Lazy,
  narrationScript,
  stackFrames,
  type AssetsCapability,
  type RunStorageCapability,
  memoryStorage,
} from "aula-engine";
import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, readChapter, say, videoRun } from "@beff/aula";
import * as runtime from "phonon-tts/raw";
import { beforeAll, expect, test } from "vitest";

import { narrateScript } from "aula-voice";
import { type FsCapability, narrators } from "aula-voice/node";
import { TEST_DOWNLOAD, PHONON_TEST_VOICE } from "../assets.ts";
import { lazy, resolvedVideo, spokenSamples } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});
const options = TEST_DOWNLOAD;

beforeAll(async () => {
  const wasm = createRequire(import.meta.url).resolve("phonon-tts/wasm/phonon_tts_simd_bg.wasm");
  await runtime.default({ module_or_path: await fs.readFile(wasm) });
});

/** The silences between sounds of `samples` at `rate`, in seconds, of `shortest` or more: each run
 * of 10 ms frames at or below -40 dBFS RMS between two frames above it. */
function silences(samples: Float32Array, rate: number, shortest: number): number[] {
  const frame = Math.round(rate / 100);
  const threshold = 10 ** (-40 / 20);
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
    frames: (made: Error) => stackFrames(engine, made),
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
  );
  const read = readChapter(project, 1, { host });
  if (read.value == null) throw new Error("the chapter did not read");
  // The two paragraph cues, without the heading: the pause after the first is the pause between
  // paragraphs.
  return (narrationScript(engine, project, [read.value])[1] ?? []).slice(1);
}

test.each(["aula/aula", PHONON_TEST_VOICE] as const)(
  "%s: the pauses that the viewer hears are the set pauses",
  { timeout: 600_000 },
  async (voice) => {
    await using run = await videoRun(await nodeEngine());
    await using lazies = Lazy.scope();
    await using runStorage = memoryStorage();
    const cues = await paragraphs();
    expect(cues.map((cue) => [cue.sentences.length, cue.sentencePause])).toEqual([
      [2, 1],
      [2, 1],
    ]);
    expect(cues[0]?.pause).toBe(2);
    const narrator = narrators({ ...capabilities, runStorage }, options).of(voice, "en");
    const chapters = await narrateScript(
      engine,
      (words, text) => narrator.speak(words, text),
      [cues],
      () => undefined,
    );
    const [chapter] = chapters;
    if (!chapter) throw new Error("no chapter");
    const samples = spokenSamples(chapter);
    const { sampleRate } = chapter.narration;
    const heard = silences(samples, sampleRate, 0.6);
    console.log(`pauses: ${voice} hears ${heard.map((s) => s.toFixed(2)).join(", ")} s`);
    expect(heard).toHaveLength(3);
    for (const [i, set] of [1, 2, 1].entries()) expect(Math.abs((heard[i] ?? 0) - set)).toBeLessThanOrEqual(0.02);
  },
);

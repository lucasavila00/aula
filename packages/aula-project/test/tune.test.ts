// The player's pauses and mix (#1115): a new tuning makes the video again, on an example of this
// repository, with a fake narrator and fake stems. A new pause gives a narration with that pause,
// and a new mix gives other music; aula's mix again gives the same samples as before.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/program";
import type { EsbuildCapability } from "../src/bundler.ts";
import { loadFixture } from "./bundled-repository.ts";
import type { BuildState, Tuning, VoiceCapability } from "../src/video-types.ts";
import {
  getEngine,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
  type Sentence,
  type SentenceSpeech,
} from "aula-engine";
import { videoBuild } from "../src/videos.ts";
import { localProject } from "../src/loaded-repository.ts";
import { listedOf } from "./listed.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

import { fakeClock } from "./clock.ts";
import type { ClockCapability } from "aula-engine/capability";

/** The engine of the tests. */
const tested = await pageEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const catalog = getEngine(tested).catalog;
const RATE = catalog.sampleRate;
const MIX = catalog.mix;

/** The row of `track` in the catalog. */
function trackOf(track: string) {
  const found = catalog.tracks.find((one) => one.id === track);
  if (found == null) throw new Error(`the catalog has no track ${track}`);
  return found;
}
const capabilities = Capabilities.create<
  AssetsCapability | EsbuildCapability | FsCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  esbuild: () => import("esbuild-wasm"),
  fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
});

/** The videos have no prebuilt voice. */
const unread = () => Promise.reject(new Error("the voices are not prebuilt"));

/** The fake narrator: 0.3 s of a constant for each word. */
const speak = ({ words }: Sentence): SentenceSpeech => {
  const each = Math.round(0.3 * RATE);
  return {
    samples: new Float32Array(each * words.length).fill(0.1),
    words: Uint32Array.from({ length: words.length }, (_, i) => i * each),
  };
};

/** Fake stems: one loop of 1 s for each instrument, each a different constant. */
const stems = trackOf("major-125").instruments.map((_, i) => new Int16Array(RATE).fill(1000 * (i + 1)));

/** The build of fixtures/two-columns with music, and each sentence that the narrator was asked for. */
async function build() {
  const loaded = await loadFixture(capabilities, path.join(ROOT, "fixtures"), "two-columns");
  const local = localProject(
    capabilities,
    { ...loaded.project, music: { seed: "tune", track: "major-125" } },
    loaded.host,
  );
  /** The text of each sentence that the narrator was asked for. */
  const asked: string[] = [];
  const built = videoBuild(
    Capabilities.create<AssetsCapability | RunStorageCapability | ClockCapability | TexCapability | VoiceCapability>({
      ...tested,
      clock: fakeClock(() => 0),
      voice: {
        read: unread,
        times: unread,
        speak: (sentence) => {
          asked.push(sentence.plain);
          return Promise.resolve(speak(sentence));
        },
        workers: () => 1,
      },
    }),
    { picked: null },
    () => Promise.resolve(listedOf([local])),
    () => Promise.resolve({ _tag: "Right", right: stems }),
  );
  built.rate(RATE);
  let last: BuildState | null | undefined = null;
  built.build.watch(local.id, {
    changed: (state) => {
      last = state;
    },
  });
  /** Chapter 1 when the build is idle: the start and the length of each cue, and its sound. */
  const chapter = async () => {
    await built.idle();
    for (let i = 0; i < 100; i++) await Promise.resolve();
    const state: BuildState | null | undefined = last;
    const drawn = state?.chapters[1];
    if (!drawn?.sound || drawn.stale) throw new Error("chapter 1 has no sound");
    // The places of its cues in the video timeline, from the start of the chapter.
    const timed = state?.video.chapters[1];
    if (!timed) throw new Error("chapter 1 has no time");
    const cues = timed.cues.map((cue) => ({
      at: cue.start.sample - timed.start.sample,
      length: cue.end.sample - cue.start.sample,
    }));
    return { cues, sound: drawn.sound };
  };
  const tune = (tuning: Tuning) => {
    built.tune(tuning, { chapter: 1, seconds: 0 });
  };
  built.build.seek(local.id, { chapter: 1, seconds: 0 });
  return { local, asked, chapter, tune };
}

/** The silence between each cue and the next, in samples. */
const gaps = (cues: readonly { at: number; length: number }[]): number[] =>
  cues.slice(1).map((cue, i) => cue.at - ((cues[i]?.at ?? 0) + (cues[i]?.length ?? 0)));

test("a new pause gives a narration with that pause, from the place that plays", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  const { local, asked, chapter, tune } = await build();
  expect(local.pauses).toEqual({ paragraphPauseSeconds: 2, sentencePauseSeconds: 1 });
  const before = await chapter();
  expect(asked.length).toBeGreaterThan(0);
  asked.length = 0;
  tune({ pauses: { paragraphPauseSeconds: 0.5, sentencePauseSeconds: 0.25 }, mix: MIX });
  const after = await chapter();
  // The pause after each paragraph is 1.5 s shorter; the other pauses (after the heading) stay.
  const shorter = gaps(before.cues).map((gap, i) => gap - (gaps(after.cues)[i] ?? 0));
  expect(shorter).toContain(1.5 * RATE);
  expect(shorter.every((d) => d === 0 || d === 1.5 * RATE)).toBe(true);
  // The video's pauses again: the same narration as before.
  tune({ pauses: null, mix: MIX });
  expect((await chapter()).cues).toEqual(before.cues);
  // The build puts the sentences that it has together again: nothing is spoken again.
  expect(asked).toEqual([]);
});

test("a new mix gives other music; aula's mix again gives the same samples", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  const { chapter, tune } = await build();
  const before = await chapter();
  tune({ pauses: null, mix: { ...MIX, underVoiceLu: MIX.underVoiceLu + 10 } });
  const quiet = await chapter();
  expect(quiet.cues).toEqual(before.cues);
  expect(quiet.sound.length).toBe(before.sound.length);
  expect(quiet.sound.some((x, n) => x !== before.sound[n])).toBe(true);
  tune({ pauses: null, mix: { ...MIX, ducksDb: { ...MIX.ducksDb, bass: -30 } } });
  expect((await chapter()).sound.some((x, n) => x !== before.sound[n])).toBe(true);
  tune({ pauses: null, mix: MIX });
  const again = await chapter();
  expect(again.sound.findIndex((x, n) => !Object.is(x, before.sound[n]))).toBe(-1);
});

// The web app and `aula export` give the same samples and the same scene for each chapter (#796). Both mix with the
// engine's mixer (crates/aula-stage/src/mix.rs), on two different paths:
//
// - The web app (`videoBuild`) draws a chapter when the narrator has spoken each of its
//   cues, on the clocks of the cues, and mixes it in steps.
// - `aula export` (`exportAudio`) narrates a chapter from all its speeches (`narratedChapter`),
//   draws on that narration, and mixes all the speeches on the timeline of the drawing.
//
// The test runs both on fixtures of this repository, with the music on, a fake narrator and fake
// stems, and compares the audio of each chapter, bit for bit. The chapters of the fixtures are
// chapters of each set of the arc of the instruments (#1381), so the two paths mix the arc the
// same way.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter, videoRun } from "@beff/aula";
import {
  getEngine,
  narrationScript,
  type TexCapability,
  type Host,
  type AssetsCapability,
  type RunStorageCapability,
  type SceneFile,
  type Sentence,
  type SentenceSpeech,
} from "aula-engine";
import { narrateScript } from "aula-voice";
import { loadMusicBed } from "aula-music";
import { expect, test } from "vitest";

import { texts, exportAudio } from "aula-video";
import type { FsCapability } from "aula-voice/program";
import type { EsbuildCapability } from "../src/bundler.ts";
import { loadFixture } from "./bundled-repository.ts";
import type { BuildState, VoiceCapability } from "../src/video-types.ts";
import { videoBuild } from "../src/videos.ts";
import { localProject } from "../src/loaded-repository.ts";
import { listedOf } from "./listed.ts";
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

/** A number from 0 to 1 from `text` and `n`: the same on each call. */
const noise = (text: string, n: number): number => {
  let h = 2166136261 ^ n;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
};

/** The fake narrator: 0.3 s for each word, and samples from the words. */
const speak = ({ words, plain }: Sentence): SentenceSpeech => {
  const each = Math.round(0.3 * RATE);
  return {
    samples: Float32Array.from({ length: each * words.length }, (_, n) => noise(plain, n) - 0.5),
    words: Uint32Array.from({ length: words.length }, (_, i) => i * each),
  };
};

/** Fake stems: one loop of 1 s for each instrument of the library. */
const stems = trackOf("major-125").instruments.map((_, i) =>
  Int16Array.from({ length: RATE }, (__, n) => Math.round((noise(String(i), n) - 0.5) * 20_000)),
);

/** The audio and the scene of each chapter in the web app: the build of the video, with a seek to each chapter,
 * until every cue of the chapter is spoken. */
async function webChapters(
  project: Parameters<typeof localProject>[1],
  files: Host,
): Promise<{ audio: Float32Array[]; scenes: SceneFile[] }> {
  const local = localProject(capabilities, project, files);
  const built = videoBuild(
    Capabilities.create<AssetsCapability | RunStorageCapability | ClockCapability | TexCapability | VoiceCapability>({
      ...tested,
      clock: fakeClock(() => 0),
      voice: {
        speak: (sentence) => Promise.resolve(speak(sentence)),
        workers: () => 1,
      },
    }),
    { picked: null },
    () => Promise.resolve(listedOf([local])),
    () => Promise.resolve({ _tag: "Right", right: stems }),
  );
  built.rate(24_000);
  const audio: Float32Array[] = [];
  const scenes: SceneFile[] = [];
  let last: BuildState | null | undefined = null;
  built.build.watch(local.id, {
    changed: (state) => {
      last = state;
      state.chapters.forEach((chapter, i) => {
        if (!chapter?.sound || !chapter.cues.every((cue) => cue.spoken)) return;
        audio[i] = chapter.sound;
        scenes[i] = chapter.scene;
      });
    },
  });
  /** Waits for the build and for the stems. */
  const idle = async (): Promise<void> => {
    await built.idle();
    for (let i = 0; i < 100; i++) await Promise.resolve();
  };
  await idle();
  const count = (last as BuildState | null | undefined)?.timeline.length ?? 0;
  for (let chapter = 0; chapter < count; chapter++) {
    built.build.seek(local.id, { chapter, seconds: 0 });
    await idle();
  }
  expect(audio.filter(Boolean)).toHaveLength(count);
  return { audio, scenes };
}

/** The audio and the scene of each chapter of `aula export` and of `aula mix`. */
async function exportedChapters(
  project: Parameters<typeof localProject>[1],
  hosted: Host,
): Promise<{ audio: Float32Array[]; scenes: SceneFile[] }> {
  const script = narrationScript(capabilities, project, texts(project, hosted));
  const spoken = await narrateScript(
    capabilities,
    (sentence) => Promise.resolve(speak(sentence)),
    script,
    () => undefined,
  );
  const chapters = spoken.map((narrated, index) => {
    const drawn = renderChapter(project, index, { voice: "aula/george", host: hosted, narration: narrated.narration });
    if (!drawn.ok || !drawn.value) throw new Error(`chapter ${String(index)} did not draw`);
    return { scene: drawn.value.scene, timeline: drawn.value.timeline, speeches: narrated.speeches };
  });
  const bed = loadMusicBed(capabilities, "major-125", stems, MIX);
  return { audio: exportAudio(capabilities, bed, chapters).chapters, scenes: chapters.map(({ scene }) => scene) };
}

/** The place where each instrument enters the arc of the chapters (crates/aula-stage/src/music.rs). */
const ENTER: Readonly<Record<string, number>> = { pulse: 0.25, piano: 0.5, pad: 0, bass: 0 };

/** The instruments that play in chapter `index` of `count`, in the order of the library: the arc
 * of the instruments. A video of one chapter plays them all. */
const setOf = (index: number, count: number): string =>
  count === 1
    ? trackOf("major-125")
        .instruments.map(({ name }) => name)
        .join("+")
    : trackOf("major-125")
        .instruments.filter(({ name }) => index >= (ENTER[name] ?? 0) * (count - 1))
        .map(({ name }) => name)
        .join("+");

const PAD_BASS = "pad+bass";
const PULSE_PAD_BASS = "pulse+pad+bass";
const ALL = "pulse+piano+pad+bass";

/** Each example with the sets of the arc that its chapters play. The bank video's first three
 * chapters (the title, chapter 1 and chapter 2) are the pad and the bass, the pulse with them, and
 * all four instruments; its later chapters repeat all four. The others have the title card and
 * one or two chapters: the pad and the bass, then all four. */
const FIXTURES: [string, string[], number | null | undefined][] = [
  ["fixtures/two-columns", [PAD_BASS, ALL], null],
  ["fixtures/embed-clip", [PAD_BASS, ALL], null],
  ["fixtures/image-scene", [PAD_BASS, ALL], null],
  ["fixtures/equity-formula", [PAD_BASS, ALL], null],
  ["fixtures/video-fonts", [PAD_BASS, ALL], null],
  ["fixtures/bank-funding-and-solvency", [PAD_BASS, PULSE_PAD_BASS, ALL], 3],
];

test.each(FIXTURES)(
  "%s: the web app and aula export give the same samples and the same scene for each chapter",
  { timeout: 120_000 },
  async (folder, want, chapters) => {
    await using _run = await videoRun(await pageEngine());
    const loaded = await loadFixture(
      capabilities,
      path.dirname(path.join(ROOT, folder)),
      path.basename(path.join(ROOT, folder)),
    );
    const project = {
      ...loaded.project,
      ...(chapters == null ? {} : { chapters: loaded.project.chapters.slice(0, chapters) }),
      music: { seed: "parity", track: "major-125" as const },
    };
    const { audio: web, scenes } = await webChapters(project, loaded.host);
    const { audio: exported, scenes: saved } = await exportedChapters(project, loaded.host);
    expect(web).toHaveLength(exported.length);
    // A prebuilt page plays the scene that `aula mix` saved: each frame is that of the page that draws it.
    expect(scenes).toEqual(saved);
    exported.forEach((samples, i) => {
      const other = web[i];
      expect(other?.length, `chapter ${String(i)}`).toBe(samples.length);
      // The same bits: no sample differs.
      const differs = samples.findIndex((x, n) => !Object.is(x, other?.[n]));
      expect(differs, `chapter ${String(i)}`).toBe(-1);
    });
    // The compared chapters are chapters of each set of the arc.
    expect([...new Set(exported.map((_, i) => setOf(i, exported.length)))].toSorted()).toEqual(want);
  },
);

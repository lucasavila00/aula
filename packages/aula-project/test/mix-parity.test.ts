// The web app and `aula export` give the same samples for each chapter (#796). Both mix with the
// engine's mixer (crates/aula-stage/src/mix.rs), on two different paths:
//
// - The web app (`videoBuild`) draws a chapter when the narrator has spoken each of its
//   cues, on the clocks of the cues, and mixes it in steps.
// - `aula export` (`exportAudio`) narrates a chapter from all its speeches (`narratedChapter`),
//   draws on that narration, and mixes all the speeches on the timeline of the drawing.
//
// The test runs both on fixtures of this repository, with the music on, a fake narrator and fake
// stems, and compares the audio of each chapter, bit for bit. A prebuilt voice plays the file of the mix (`aula mix`) in
// place of a mix of the web app: the same audio, rounded to 16 bits, from parts of the files, with no request of a sentence
// or of a stem. The chapters of the fixtures are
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
  type Sentence,
  type SentenceSpeech,
} from "aula-engine";
import type { ChapterTimes, VideoTimes } from "aula-engine/contract";
import { cueSentences, narrateScript } from "aula-voice";
import { joinChapters, loadMusicBed } from "aula-music";
import { expect, test, vi } from "vitest";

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

/** What the page of these voices never asks for. */
const unread = () => Promise.reject(new Error("the page asked for the files of the other kind of voice"));

/** The files of a prebuilt voice: the times of the video, and each file by its name. */
interface Prebuilt {
  times: VideoTimes;
  files: ReadonlyMap<string, Uint8Array>;
}

/** The fake narrator: 0.3 s for each word, and samples from the words. */
const speak = ({ words, plain }: Sentence): SentenceSpeech => {
  const each = Math.round(0.3 * RATE);
  return {
    samples: Float32Array.from({ length: each * words.length }, (_, n) => noise(plain, n) - 0.5),
    words: Uint32Array.from({ length: words.length }, (_, i) => i * each),
  };
};

/** `x` rounded as the engine rounds it: a half goes away from 0. */
const roundAway = (x: number): number => Math.sign(x) * Math.round(Math.abs(Math.fround(x)));

/** Fake stems: one loop of 1 s for each instrument of the library. */
const stems = trackOf("major-125").instruments.map((_, i) =>
  Int16Array.from({ length: RATE }, (__, n) => Math.round((noise(String(i), n) - 0.5) * 20_000)),
);

/** The audio of each chapter in the web app: the build of the video, with a seek to each chapter,
 * until every cue of the chapter is spoken. */
async function webAudio(project: Parameters<typeof localProject>[1], files: Host): Promise<Float32Array[]> {
  const local = localProject(capabilities, project, files);
  const built = videoBuild(
    Capabilities.create<AssetsCapability | RunStorageCapability | ClockCapability | TexCapability | VoiceCapability>({
      ...tested,
      clock: fakeClock(() => 0),
      voice: {
        read: unread,
        times: unread,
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
  let last: BuildState | null | undefined = null;
  built.build.watch(local.id, {
    changed: (state) => {
      last = state;
      state.chapters.forEach((chapter, i) => {
        if (chapter?.sound && chapter.cues.every((cue) => cue.spoken)) audio[i] = chapter.sound;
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
  return audio;
}

/** The audio of the video in the web app with the prebuilt voice `prebuilt`: the pieces of the build, with a seek to each
 * 50 seconds. Each request has at most 10 seconds, and the answers are the bytes of the files. */
async function savedAudio(
  project: Parameters<typeof localProject>[1],
  files: Host,
  prebuilt: Prebuilt,
): Promise<Float32Array> {
  const local = localProject(capabilities, project, files);
  /** The bytes that the build asked for, of each file. */
  const got = new Map([...prebuilt.files].map(([name, bytes]) => [name, new Uint8Array(bytes.length)]));
  const built = videoBuild(
    Capabilities.create<AssetsCapability | RunStorageCapability | ClockCapability | TexCapability | VoiceCapability>({
      ...tested,
      clock: fakeClock(() => 0),
      voice: {
        read: (_voice, { name, first, last }, _signal, take) => {
          expect(last - first + 1).toBeLessThanOrEqual(480_000);
          const bytes = prebuilt.files.get(name)?.slice(first, last + 1) ?? new Uint8Array();
          got.get(name)?.set(bytes, first);
          take(bytes.slice(0, 100_001));
          take(bytes.slice(100_001));
          return Promise.resolve();
        },
        times: () => Promise.resolve(prebuilt.times),
        speak: unread,
        workers: () => 1,
      },
    }),
    { picked: null, prebuiltVoices: [local.narrator] },
    () => Promise.resolve(listedOf([local])),
    unread,
  );
  built.rate(RATE);
  const pieces = new Map<number, Float32Array>();
  /** The end of the last piece, in seconds of the video. */
  let heard = 0;
  built.build.watch(local.id, {
    changed: (state) => {
      for (const { index, samples, part } of state.pieces ?? []) {
        pieces.set(index, samples);
        heard = Math.max(heard, part.end);
      }
    },
  });
  // The player keeps 60 seconds after its position.
  let start = 0;
  for (const [chapter, { timeline }] of prebuilt.times.chapters.entries()) {
    const length = timeline.samples / RATE;
    for (let seconds = 0; seconds < length; seconds += 50) {
      built.build.seek(local.id, { chapter, seconds });
      const end = start + Math.min(seconds + 50, length);
      await vi.waitFor(() => {
        expect(heard).toBeGreaterThan(end - 0.001);
      }, 60_000);
    }
    start += length;
  }
  built.stop();
  for (const [name, bytes] of prebuilt.files)
    expect(Buffer.from(bytes).equals(got.get(name) ?? Buffer.of())).toBe(true);
  const ordered = [...pieces].toSorted(([a], [b]) => a - b).map(([, samples]) => Buffer.from(samples.buffer));
  return new Float32Array(Uint8Array.from(Buffer.concat(ordered)).buffer);
}

/** The audio of each chapter of `aula export`, and the files of a prebuilt voice from it. */
async function exportedAudio(
  project: Parameters<typeof localProject>[1],
  hosted: Host,
): Promise<{ exported: Float32Array[]; prebuilt: Prebuilt }> {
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
    return { timeline: drawn.value.timeline, speeches: narrated.speeches };
  });
  const exported = exportAudio(capabilities, loadMusicBed(capabilities, "major-125", stems, MIX), chapters).chapters;
  const { soundFile } = getEngine(capabilities).music;
  const files = new Map<string, Uint8Array>();
  const times = chapters.map(({ timeline }, index): ChapterTimes => {
    const { name, bytes } = soundFile(exported[index] ?? new Float32Array());
    files.set(name, bytes);
    const sentences = (script[index] ?? []).flatMap((cue) => cueSentences(capabilities, cue).map(speak));
    return {
      sound: name,
      tail: bytes.length / 2 - timeline.samples,
      sentences: sentences.map(({ samples, words }) => ({ samples: samples.length, words: [...words] })),
      timeline,
    };
  });
  return { exported, prebuilt: { times: { chapters: times }, files } };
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
 * all four instruments; its later chapters repeat all four. The two others have the title card and
 * one chapter: the pad and the bass, then all four. */
const FIXTURES: [string, string[], number | null | undefined][] = [
  ["fixtures/two-columns", [PAD_BASS, ALL], null],
  ["fixtures/embed-clip", [PAD_BASS, ALL], null],
  ["fixtures/bank-funding-and-solvency", [PAD_BASS, PULSE_PAD_BASS, ALL], 3],
];

test.each(FIXTURES)(
  "%s: the web app, aula export and a prebuilt voice give the same samples for each chapter",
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
    const web = await webAudio(project, loaded.host);
    const { exported, prebuilt } = await exportedAudio(project, loaded.host);
    const saved = await savedAudio(project, loaded.host, prebuilt);
    expect(web).toHaveLength(exported.length);
    exported.forEach((samples, i) => {
      const other = web[i];
      expect(other?.length, `chapter ${String(i)}`).toBe(samples.length);
      // The same bits: no sample differs.
      const differs = samples.findIndex((x, n) => !Object.is(x, other?.[n]));
      expect(differs, `chapter ${String(i)}`).toBe(-1);
    });
    // The saved sound is the sum of the same chapters, rounded to 16 bits: each tail is in the start of the next chapter.
    const parts = prebuilt.times.chapters.map(({ timeline }, i) => ({
      samples: (exported[i] ?? new Float32Array()).map(
        (x) => roundAway(Math.min(1, Math.max(-1, x)) * 32_767) / 32_767,
      ),
      length: timeline.samples,
    }));
    const whole = joinChapters(capabilities, parts);
    expect(saved.length).toBe(whole.length);
    expect(saved.findIndex((x, n) => x !== whole[n])).toBe(-1);
    // The compared chapters are chapters of each set of the arc.
    expect([...new Set(exported.map((_, i) => setOf(i, exported.length)))].toSorted()).toEqual(want);
  },
);

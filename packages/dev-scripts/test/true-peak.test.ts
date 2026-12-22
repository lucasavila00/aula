// The true peak of the mixed audio of a video (#824), for two voices of aula: the long music fixture
// in English (`fixtures/pages/a-long-music-video`) and the Portuguese fixture
// (`fixtures/language-pt-br`), whose voice has the highest peaks. Each chapter is narrated by
// aula-voice, drawn for its waits, and mixed by the engine with the bed of one seed in each track of
// the library (#1379) (`exportAudio`, the audio that `aula export` encodes and that the web app
// plays). The true peak (ITU-R BS.1770, 4× oversampling, loudness.ts) is -1 dBTP or lower.
// It gets the weight file and the stems as the CLI does (assets.ts: the asset cache, downloaded on
// first use). It runs the model. `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter, TRACKS, videoRun } from "@beff/aula";
import {
  Lazy,
  narrationScript,
  getEngine,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import { expect, test } from "vitest";

import { narratedChapter, type Speech, voiceNarrator } from "aula-voice";
import { loadMusicBed, pickBed, musicStems } from "aula-music";
import { type FsCapability } from "aula-voice/node";
import { sharedStorage, voiceBag } from "../assets.ts";
import { texts } from "../../aula-video/src/chapters.ts";
import { exportAudio } from "../../aula-video/src/export.ts";
import { fixtureVideo } from "./fixture-video.ts";
import { loudness, truePeak } from "./loudness.ts";
import { nodeEngine } from "@beff/aula/node";
import type { RepositoryModulesCapability } from "../../aula-cli/src/capabilities.ts";
import { nodeModules } from "../../aula-cli/src/node-modules.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
/** The seed of the bed. */
const SEED = "warm-field";

/** The voices, and the fixture that each one speaks. The title and the first three chapters of the
 * long fixture cover each set of the arc of the instruments (pad and bass, pulse, all four): the
 * later chapters repeat the same set. */
const VOICES = [
  { voice: "aula/george", language: "en", folder: "fixtures/pages", video: "a-long-music-video" },
  { voice: "aula/dora-pt", language: "pt-br", folder: "fixtures/language-pt-br", video: "language-pt-br" },
] as const;

const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
  repositoryModules: nodeModules,
});

test.each(VOICES)(
  "$voice: the mixed audio of a video has a true peak of -1 dBTP or lower in each track",
  { timeout: 1_800_000 },
  async ({ voice, language, folder, video }) => {
    await using _run = await videoRun(await nodeEngine());
    const MIX = getEngine(tested).site.catalog().mix;
    await using _lazies = Lazy.scope();
    const loaded = await fixtureVideo(capabilities, ROOT, path.join(ROOT, folder), video);
    const project = loaded.video;
    const hosted = loaded.host;
    const script = narrationScript(tested, project, texts(project, hosted));
    const narrator = voiceNarrator(voiceBag(sharedStorage), voice, language);
    const chapters = [];
    for (const [index, cues] of script.slice(0, 4).entries()) {
      const speeches: Speech[] = [];
      for (const cue of cues) speeches.push(await narrator.speak(cue.words, cue));
      const narrated = narratedChapter(tested, cues, speeches);
      const drawn = renderChapter(project, index, {
        voice,
        host: hosted,
        narration: narrated.narration,
      });
      if (!drawn.ok || !drawn.value) throw new Error(`chapter ${String(index)} did not draw`);
      chapters.push({ timeline: drawn.value.timeline, speeches });
    }
    for (const track of TRACKS) {
      const files = pickBed(tested, track, SEED).files;
      const bed = loadMusicBed(tested, track, await musicStems(voiceBag(sharedStorage), files), MIX);
      const { samples, sampleRate } = exportAudio(tested, bed, chapters);
      const peak = truePeak(samples);
      console.log(
        `true-peak: ${voice}: ${track}: ${String(chapters.length)} chapters, ${(samples.length / sampleRate).toFixed(1)} s, ` +
          `${loudness(samples, sampleRate).toFixed(1)} LUFS, true peak ${peak.toFixed(2)} dBTP`,
      );
      expect(samples.length).toBeGreaterThan(30 * sampleRate);
      expect(peak).toBeLessThanOrEqual(-1);
    }
  },
);

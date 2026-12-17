// The true peak of the whole audio of the long music fixture (`fixtures/pages/a-long-music-video`) (#824): every chapter, narrated by aula-voice,
// drawn for its waits, and mixed by the engine with the music bed of the project's seed in each
// track of the library (#1379) (`exportAudio`,
// the audio that `aula export` encodes and that the web app plays). The true peak (ITU-R BS.1770,
// 4× oversampling, loudness.ts) is -1 dBTP or lower.
// It gets the weight file and the stems as the CLI does (assets.ts: the asset cache, downloaded on
// first use). It runs the model. `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter, TRACKS, videoRun } from "@beff/aula";
import {
  getG2pMemoized,
  Lazy,
  narrationScript,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
  memoryStorage,
} from "aula-engine";
import { expect, test } from "vitest";

import { narratedChapter, type Speech } from "aula-voice";
import { loadMusicBed, pickBed, MUSIC_MIX } from "aula-music";
import { aulaVoice, type FsCapability } from "aula-voice/node";
import { musicStems } from "aula-music/node";
import { TEST_DOWNLOAD } from "../assets.ts";
import { texts } from "../../aula-video/src/chapters.ts";
import { exportAudio } from "../../aula-video/src/export.ts";
import { host, loadVideo } from "aula-project/node";
import { loudness, truePeak } from "../loudness.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const PROJECT = path.join(ROOT, "fixtures/pages/a-long-music-video");

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});
const options = TEST_DOWNLOAD;

test(
  "the whole mixed audio of the long music fixture has a true peak of -1 dBTP or lower in each track",
  { timeout: 1_800_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using lazies = Lazy.scope();
    await using runStorage = memoryStorage();
    const project = await loadVideo(
      capabilities,
      (url) => import(url),
      ROOT,
      path.dirname(PROJECT),
      [],
      undefined,
      path.basename(PROJECT),
    );
    if (project.music === false) throw new Error("the long music fixture has no music");
    const hosted = host(capabilities, engine, ROOT, []);
    const script = narrationScript(engine, project, texts(project, hosted));
    const narrator = aulaVoice({ ...capabilities, runStorage }, options, "en");
    const chapters = [];
    for (const [index, cues] of script.entries()) {
      const speeches: Speech[] = [];
      for (const cue of cues) speeches.push(await narrator.speak(cue.words, cue));
      const narrated = narratedChapter(engine, cues, speeches);
      const drawn = renderChapter(project, index, { host: hosted, narration: narrated.narration });
      if (!drawn.ok || !drawn.value) throw new Error(`chapter ${String(index)} did not draw`);
      chapters.push({ timeline: drawn.value.timeline, speeches });
    }
    for (const track of TRACKS) {
      const files = pickBed(engine, track, project.music.seed);
      const bed = loadMusicBed(engine, track, await musicStems(capabilities, options, files), MUSIC_MIX);
      const { samples, sampleRate } = exportAudio(engine, bed, chapters);
      const peak = truePeak(samples);
      console.log(
        `true-peak: ${track}: ${String(chapters.length)} chapters, ${(samples.length / sampleRate).toFixed(1)} s, ` +
          `${loudness(samples, sampleRate).toFixed(1)} LUFS, true peak ${peak.toFixed(2)} dBTP`,
      );
      expect(samples.length).toBeGreaterThan(60 * sampleRate);
      expect(peak).toBeLessThanOrEqual(-1);
    }
  },
);

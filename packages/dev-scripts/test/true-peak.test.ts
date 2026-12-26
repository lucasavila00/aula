// The true peak of the mixed audio of a video (#824), for aula/dora-pt, the voice of aula with the highest
// peaks: the Portuguese fixture (`fixtures/language-pt-br`). Each chapter is narrated by the aula program, drawn for
// its waits, and mixed by the engine with the bed of one seed in one track of the library (#1379): the peak is
// that of the voice, and the same in each track (`exportAudio`, the audio that `aula export` encodes and that
// the web app plays). The true peak (ITU-R BS.1770, 4× oversampling, loudness.ts) is -1 dBTP or lower.
// It gets the stems as the CLI does (assets.ts: the asset cache, downloaded on first use). `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter, videoRun, videoText } from "@beff/aula";
import {
  Lazy,
  getEngine,
  type TexCapability,
  type AssetsCapability,
  type HighlightCapability,
  type RunStorageCapability,
} from "aula-engine";
import { expect, test } from "vitest";

import { cueSpeech, narratedChapter, type Speech } from "aula-voice";
import { loadMusicBed, pickBed, musicStems } from "aula-music";
import { type FsCapability } from "aula-voice/program";
import { sharedStorage, voiceBag } from "../assets.ts";
import { texts } from "../../aula-video/src/chapters.ts";
import { exportAudio } from "../../aula-video/src/export.ts";
import { loadFixture } from "../../aula-project/test/bundled-repository.ts";
import { loudness, truePeak } from "./loudness.ts";
import { programSpeech } from "./program-voice.ts";
import { narrationScript, pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
/** The seed of the bed. */
const SEED = "warm-field";

const TRACK = "major-125";
const LANGUAGE = "pt-BR";

const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | HighlightCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
});

test(
  "the mixed audio of a video has a true peak of -1 dBTP or lower",
  { tags: ["program"], timeout: 1_800_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    const MIX = getEngine(tested).catalog.mix;
    await using _lazies = Lazy.scope();
    const loaded = await loadFixture(capabilities, path.join(ROOT, "fixtures/language-pt-br"), "language-pt-br");
    const project = loaded.project;
    const hosted = loaded.host;
    const script = await narrationScript(LANGUAGE, videoText(project, texts(project, hosted), hosted));
    const speak = await programSpeech(tested, LANGUAGE, script.flat());
    const chapters = [];
    for (const [index, cues] of script.entries()) {
      const speeches: Speech[] = [];
      for (const cue of cues) speeches.push(await cueSpeech(tested, cue, speak));
      const narrated = narratedChapter(tested, cues, speeches);
      const drawn = renderChapter(project, index, {
        host: hosted,
        narration: narrated.narration,
      });
      if (!drawn.ok || !drawn.value) throw new Error(`chapter ${String(index)} did not draw`);
      chapters.push({ timeline: drawn.value.timeline, speeches });
    }
    const files = pickBed(tested, TRACK, SEED).files;
    const bed = loadMusicBed(tested, TRACK, await musicStems(voiceBag(sharedStorage), files), MIX);
    const { samples, sampleRate } = exportAudio(tested, bed, chapters);
    const peak = truePeak(samples);
    console.log(
      `true-peak: ${LANGUAGE}: ${TRACK}: ${String(chapters.length)} chapters, ${(samples.length / sampleRate).toFixed(1)} s, ` +
        `${loudness(samples, sampleRate).toFixed(1)} LUFS, true peak ${peak.toFixed(2)} dBTP`,
    );
    expect(samples.length).toBeGreaterThan(30 * sampleRate);
    expect(peak).toBeLessThanOrEqual(-1);
  },
);

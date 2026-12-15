// The true peak of the whole audio of the long music fixture (`fixtures/pages/a-long-music-video`) (#824): every chapter, narrated by aula-voice,
// drawn for its waits, and mixed by the engine with the music bed of the project (`exportAudio`,
// the audio that `aula export` encodes and that the web app plays). The true peak (ITU-R BS.1770,
// 4× oversampling, loudness.ts) is -1 dBTP or lower.
// It reads the weight file and the stems from the models folder and never downloads
// (fetch-assets.ts puts the release files there). It runs the model. `pnpm test` runs it with
// the narration tests, after fetch-assets.ts.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter } from "@beff/aula-core";
import { loadEngine } from "@beff/aula-core/run";
import { narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { joinChapter, loadMusicBed, pickBed, type Speech } from "../../aula-narration/src/index.ts";
import { aulaVoice, type FsCapability } from "../../aula-narration/src/node.ts";
import { musicStems } from "../../aula-narration/src/music-node.ts";
import { ASSETS, noDownload } from "../assets.ts";
import { texts } from "../../aula-video/src/chapters.ts";
import { exportAudio } from "../../aula-video/src/export.ts";
import { host, loadVideo } from "../../aula-video/src/node.ts";
import { loudness, truePeak } from "../loudness.ts";
import { MUSIC_MIX } from "../../aula-narration/src/music.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const PROJECT = path.join(ROOT, "fixtures/pages/a-long-music-video");

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
const options = {
  fetch: noDownload,
  sleep: () => Promise.resolve(),
  cache: ASSETS,
  downloading: () => undefined,
  downloadTried: () => undefined,
};

test(
  "the whole mixed audio of the long music fixture has a true peak of -1 dBTP or lower",
  { timeout: 1_800_000 },
  async () => {
    await loadEngine();
    const project = await loadVideo(capabilities, (url) => import(url), ROOT, PROJECT, [], [], undefined);
    if (project.music === false) throw new Error("the long music fixture has no music");
    const hosted = host(capabilities, ROOT, []);
    const script = narrationScript(project, texts(project, hosted));
    const narrator = aulaVoice(capabilities, options, "en");
    const chapters = [];
    for (const [index, cues] of script.entries()) {
      const speeches: Speech[] = [];
      for (const cue of cues) speeches.push(await narrator.speak(cue.words, cue));
      const narrated = joinChapter(cues, speeches);
      const drawn = renderChapter(project, index, { host: hosted, narration: narrated.narration });
      if (!drawn.ok || !drawn.value) throw new Error(`chapter ${String(index)} did not draw`);
      chapters.push({ narrated, waits: drawn.value.waits, embeds: drawn.value.embeds });
    }
    const bed = loadMusicBed(await musicStems(capabilities, options, pickBed(project.music.seed)), MUSIC_MIX);
    const { samples, sampleRate } = exportAudio(bed, chapters);
    const peak = truePeak(samples);
    console.log(
      `true-peak: ${String(chapters.length)} chapters, ${(samples.length / sampleRate).toFixed(1)} s, ` +
        `${loudness(samples, sampleRate).toFixed(1)} LUFS, true peak ${peak.toFixed(2)} dBTP`,
    );
    expect(samples.length).toBeGreaterThan(60 * sampleRate);
    expect(peak).toBeLessThanOrEqual(-1);
  },
);

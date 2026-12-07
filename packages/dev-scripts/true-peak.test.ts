// The true peak of the whole audio of project 01 (#824): every chapter, narrated by aula-voice,
// drawn for its waits, and mixed by the engine with the music bed of the project (`exportAudio`,
// the audio that `aula export` encodes and that the web app plays). The true peak (ITU-R BS.1770,
// 4× oversampling, loudness.ts) is -1 dBTP or lower.
// The weight file and the stems download on first use, and the workflow caches them. Outside CI
// it skips when the weight file is missing. It runs the model. `pnpm test` runs it with the
// narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter } from "@beff/aula-core";
import { loadEngine } from "@beff/aula-core/run";
import { narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { AULA_VOICE_WEIGHTS, joinChapter, loadMusicBed, pickBed, type Speech } from "../aula-narration/src/index.ts";
import { aulaVoice, aulaVoiceFolder, type FsCapability, musicStems } from "../aula-narration/src/node.ts";
import { texts } from "../aula-project/src/chapters.ts";
import { exportAudio } from "../aula-project/src/export.ts";
import { host, loadProject } from "../aula-project/src/node.ts";
import { loudness, truePeak } from "./loudness.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const MODELS = path.join(os.homedir(), ".cache/aula/models");
const PROJECT = path.join(ROOT, "projects/01-from-request-to-video");

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
const options = { fetch, models: MODELS, downloading: () => undefined };

const ci = process.env["CI"] !== undefined;
const weights = path.join(aulaVoiceFolder(MODELS), AULA_VOICE_WEIGHTS.path);

test.skipIf(!existsSync(weights) && !ci)(
  "the whole mixed audio of project 01 has a true peak of -1 dBTP or lower",
  { timeout: 1_800_000 },
  async () => {
    await loadEngine();
    const project = await loadProject(capabilities, (url) => import(url), ROOT, PROJECT);
    if (project.music === false) throw new Error("project 01 has no music");
    const hosted = host(capabilities, ROOT);
    const script = narrationScript(project, texts(project, hosted));
    const narrator = aulaVoice(capabilities, options);
    const chapters = [];
    for (const [index, cues] of script.entries()) {
      const speeches: Speech[] = [];
      for (const cue of cues) speeches.push(await narrator.speak(cue.words));
      const narrated = joinChapter(cues, speeches);
      const drawn = renderChapter(project, index, { host: hosted, narration: narrated.narration });
      if (!drawn.ok || !drawn.value) throw new Error(`chapter ${String(index)} did not draw`);
      chapters.push({ narrated, waits: drawn.value.waits, embeds: drawn.value.embeds });
    }
    const bed = loadMusicBed(await musicStems(capabilities, options, pickBed(project.music.seed)));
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

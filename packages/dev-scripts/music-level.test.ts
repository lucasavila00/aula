// The level of the music bed under the narration (#785), measured as loudness (EBU R128,
// loudness.ts) on a chapter of a real video: the narration of aula-voice, and the bed of the
// pinned library (the release of aula-ost) with the levels of crates/aula-engine/src/music.rs.
// - Under speech, the bed is 24 to 26 LU under the narration.
// - With no duck (a long pause, the cards), it is 14 to 16 LU under the narration.
// The weight file and the stems download on first use, and the workflow caches them. Outside CI
// it skips when the weight file is missing. It runs the model. `pnpm test` runs it with the
// narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { loadEngine } from "@beff/aula-core/run";
import { narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import {
  AULA_VOICE_WEIGHTS,
  joinChapter,
  loadMusicBed,
  musicSpans,
  pickBed,
  type Speech,
} from "../aula-narration/src/index.ts";
import { aulaVoice, aulaVoiceFolder, type FsCapability, musicStems } from "../aula-narration/src/node.ts";
import { texts } from "../aula-project/src/chapters.ts";
import { host, loadProject } from "../aula-project/src/node.ts";
import { loudness } from "./loudness.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const MODELS = path.join(os.homedir(), ".cache/aula/models");
const PROJECT = path.join(ROOT, "projects/01-from-request-to-video");

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
const options = { fetch, models: MODELS, downloading: () => undefined };

const ci = process.env["CI"] !== undefined;
const weights = path.join(aulaVoiceFolder(MODELS), AULA_VOICE_WEIGHTS.path);

/** The samples of `samples` that are in `spans`, one after the other. */
function inside(samples: Float32Array, spans: readonly { start: number; end: number }[]): Float32Array {
  const parts = spans.map(({ start, end }) => samples.subarray(start, Math.min(end, samples.length)));
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

test.skipIf(!existsSync(weights) && !ci)(
  "the bed is 24 to 26 LU under the narration in its speech, and 14 to 16 LU under it with no duck",
  { timeout: 1_200_000 },
  async () => {
    await loadEngine();
    const project = await loadProject(capabilities, (url) => import(url), ROOT, PROJECT);
    if (project.music === false) throw new Error("project 01 has no music");
    const script = narrationScript(project, texts(project, host(capabilities, ROOT)));
    // Chapter 1: the first chapter after the title, with its heading card and its paragraphs.
    const cues = script[1] ?? [];
    expect(cues.length).toBeGreaterThan(2);
    const narrator = aulaVoice(capabilities, options);
    const speeches: Speech[] = [];
    for (const cue of cues) speeches.push(await narrator.speak(cue.words));
    const { narration, samples } = joinChapter(cues, speeches);
    const rate = narration.sampleRate;

    const bed = loadMusicBed(await musicStems(capabilities, options, pickBed(project.music.seed)));
    const timeline = { narration, waits: [], clips: [] };
    const music = bed.chapter(timeline, 1, 3).subarray(0, samples.length);
    // The same chapter with no speech: the bed with no duck. The first second is its crossfade in.
    const up = bed.chapter({ ...timeline, narration: { ...narration, cues: [] } }, 1, 3).subarray(rate, samples.length);

    const speech = musicSpans(timeline).filter((span) => span.kind === "speech");
    const voice = loudness(inside(samples, speech), rate);
    const under = voice - loudness(inside(music, speech), rate);
    const pause = voice - loudness(up, rate);
    console.log(
      `music-level: narration ${voice.toFixed(1)} LUFS, bed ${under.toFixed(1)} LU under in speech, ${pause.toFixed(1)} LU under with no duck`,
    );
    expect(under).toBeGreaterThanOrEqual(24);
    expect(under).toBeLessThanOrEqual(26);
    expect(pause).toBeGreaterThanOrEqual(14);
    expect(pause).toBeLessThanOrEqual(16);
  },
);

// The level of the music bed under the narration (#785, #818), measured on chapter 1 of the long music fixture (`fixtures/pages/a-long-music-video`):
// the narration of aula-voice, and the bed of the pinned library (the release of aula-ost) with the
// levels of crates/aula-engine/src/music.rs and packages/aula-narration/src/music.ts.
// The chapter is measured three times, once for each set of the arc of the instruments (#1381):
// as chapter 1 of 8 (the pad and the bass), as chapter 2 of 8 (the pad, the bass and the pulse)
// and as chapter 4 of 8 (all four instruments).
// - Loudness (EBU R128, loudness.ts): with all four instruments, under speech, the bed is 33 to
//   35 LU under the narration; with no duck (a long pause), 22 to 24 LU, as before the arc. The
//   pad and the bass are 0.5 to 1.1 LU lower than that under speech, and 1.0 to 1.7 LU lower
//   with no duck; the pad, the bass and the pulse are 0.3 to 0.9 LU lower under speech, and 0.6
//   to 1.2 LU lower with no duck.
// - In each 1/3-octave band of 250 Hz to 1 kHz (the voice band), the voice is at least 28 dB over
//   the bed under speech, and at least 17 dB over the bed with no duck, in each set.
// - The duck in the pause after the heading is within 1.5 dB of the duck in the pauses between
//   the paragraphs: the bed does not swell after a heading.
// - The true peak of the mix of the chapter (the engine's mixer: narration and bed, at the gain of
//   the mix) is -1 dBTP or lower, in each set. true-peak.test.ts checks the whole video.
// It reads the weight file and the stems from the models folder and never downloads
// (fetch-assets.ts puts the release files there). It runs the model. `pnpm test` runs it with
// the narration tests, after fetch-assets.ts.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { loadEngine } from "@beff/aula-core/run";
import { LEAD_MARGIN, narrationScript, TRAIL_MARGIN } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { joinChapter, loadMusicBed, musicSpans, pickBed, type Speech } from "../../aula-narration/src/index.ts";
import { aulaVoice, type FsCapability } from "../../aula-narration/src/node.ts";
import { musicStems } from "../../aula-narration/src/music-node.ts";
import { ASSETS, noDownload } from "../assets.ts";
import { texts } from "../../aula-video/src/chapters.ts";
import { host, loadVideo } from "../../aula-video/src/node.ts";
import { bandLevels, loudness, truePeak } from "../loudness.ts";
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

/** Each of `xs` with one decimal. */
const dB = (xs: number[]): string => xs.map((x) => x.toFixed(1)).join(" ");

/** The root mean square of `x`. */
const rms = (x: Float32Array): number => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

test(
  "the bed is under the narration in loudness, in the voice band, after the heading and in true peak",
  { timeout: 1_200_000 },
  async () => {
    await loadEngine();
    const project = await loadVideo(capabilities, (url) => import(url), ROOT, PROJECT, [], [], undefined);
    if (project.music === false) throw new Error("the long music fixture has no music");
    const script = narrationScript(project, texts(project, host(capabilities, ROOT, [])));
    // Chapter 1: the first chapter after the title, with its heading card and its paragraphs.
    const cues = script[1] ?? [];
    expect(cues.length).toBeGreaterThan(2);
    const narrator = aulaVoice(capabilities, options, "en");
    const speeches: Speech[] = [];
    for (const cue of cues) speeches.push(await narrator.speak(cue.words, cue));
    const { narration, samples } = joinChapter(cues, speeches);
    const rate = narration.sampleRate;

    const bed = loadMusicBed(await musicStems(capabilities, options, pickBed(project.music.seed)), MUSIC_MIX);
    const timeline = { narration, waits: [], clips: [] };

    const spans = musicSpans(timeline).toSorted((a, b) => a.start - b.start);
    // The sound of each speech: its span without its two margins (`LEAD_MARGIN` before its first
    // sound and `TRAIL_MARGIN` after its last sound). The bed ducks under the margins too, but they
    // are not voice.
    const lead = Math.round(LEAD_MARGIN * rate);
    const trail = Math.round(TRAIL_MARGIN * rate);
    const speech = spans
      .filter((span) => span.kind === "speech")
      .map((span) => ({ start: span.start + lead, end: span.end - trail }));
    const voice = loudness(inside(samples, speech), rate);
    const centers = [250, 315, 400, 500, 630, 800, 1000];
    const voiceBands = bandLevels(inside(samples, speech), rate, centers);

    /** The levels of the bed when the chapter is chapter `index` of 8, which plays one set of the
     * arc: the LU under the narration under speech and with no duck, the gap of each band of the
     * voice, the swell after the heading, and the true peak of the mix. */
    const levels = (index: number) => {
      const music = bed.chapter(timeline, index, 8).subarray(0, samples.length);
      // The same chapter with no speech: the bed with no duck. The first 2 seconds are its crossfade in.
      const full = bed
        .chapter({ ...timeline, narration: { ...narration, cues: [] } }, index, 8)
        .subarray(0, samples.length);
      const up = full.subarray(2 * rate);
      const under = voice - loudness(inside(music, speech), rate);
      const pause = voice - loudness(up, rate);
      const underBands = bandLevels(inside(music, speech), rate, centers);
      const upBands = bandLevels(up, rate, centers);
      const gapsUnder = voiceBands.map((v, i) => v - (underBands[i] ?? 0));
      const gapsUp = voiceBands.map((v, i) => v - (upBands[i] ?? 0));
      // The duck in each pause between two spans: the bed there over the bed with no duck, in dB.
      const ducks = spans.slice(1).map((span, i) => {
        const from = spans[i]?.end ?? 0;
        return 20 * Math.log10(rms(music.subarray(from, span.start)) / rms(full.subarray(from, span.start)));
      });
      const [afterHeading = 0, ...between] = ducks;
      const median = between.toSorted((a, b) => a - b)[Math.floor(between.length / 2)] ?? 0;
      using mixer = bed.mixer(timeline, index, 8, 24_000);
      const peak = truePeak(mixer.mix([{ at: 0, samples }], 1));
      return { under, pause, gapsUnder, gapsUp, swell: afterHeading - median, pauses: between.length, peak };
    };

    const all = levels(4);
    const pulse = levels(2);
    const low = levels(1);
    const sets: [string, ReturnType<typeof levels>][] = [
      ["all four", all],
      ["pad+bass+pulse", pulse],
      ["pad+bass", low],
    ];
    console.log(`music-level: narration ${voice.toFixed(1)} LUFS`);
    for (const [name, set] of sets) {
      console.log(
        `music-level: ${name}: bed ${set.under.toFixed(1)} LU under in speech, ${set.pause.toFixed(1)} LU under with no duck, ` +
          `true peak ${set.peak.toFixed(2)} dBTP`,
      );
      console.log(
        `music-level: ${name}: bands ${centers.join(" ")} Hz: gap under speech ${dB(set.gapsUnder)}, with no duck ${dB(set.gapsUp)}`,
      );
      console.log(
        `music-level: ${name}: swell after the heading ${set.swell.toFixed(1)} dB (median of ${String(set.pauses)} pauses)`,
      );
    }

    // The full bed, as before the arc.
    expect(all.under).toBeGreaterThanOrEqual(33);
    expect(all.under).toBeLessThanOrEqual(35);
    expect(all.pause).toBeGreaterThanOrEqual(22);
    expect(all.pause).toBeLessThanOrEqual(24);
    // The arc: no set gets more gain, so the sets without an instrument are quieter.
    expect(low.under - all.under).toBeGreaterThanOrEqual(0.5);
    expect(low.under - all.under).toBeLessThanOrEqual(1.1);
    expect(low.pause - all.pause).toBeGreaterThanOrEqual(1.0);
    expect(low.pause - all.pause).toBeLessThanOrEqual(1.7);
    expect(pulse.under - all.under).toBeGreaterThanOrEqual(0.3);
    expect(pulse.under - all.under).toBeLessThanOrEqual(0.9);
    expect(pulse.pause - all.pause).toBeGreaterThanOrEqual(0.6);
    expect(pulse.pause - all.pause).toBeLessThanOrEqual(1.2);
    for (const set of [all, pulse, low]) {
      for (const gap of set.gapsUnder) expect(gap).toBeGreaterThanOrEqual(28);
      for (const gap of set.gapsUp) expect(gap).toBeGreaterThanOrEqual(17);
      expect(set.pauses).toBeGreaterThan(0);
      expect(Math.abs(set.swell)).toBeLessThanOrEqual(1.5);
      expect(set.peak).toBeLessThanOrEqual(-1);
    }
  },
);

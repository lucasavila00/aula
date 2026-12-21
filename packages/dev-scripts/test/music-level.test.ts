// The level of the music bed under the narration, measured on chapter 1 of the long music fixture
// (`fixtures/pages/a-long-music-video`), with the narration of aula-voice and the bed of the
// fixture's seed in each track of the pinned library. The chapter is measured once for each set of
// the arc of the instruments: chapter 1 of 8 (the pad and the bass), chapter 2 of 8 (and the
// pulse) and chapter 4 of 8 (all four). The checks hold for any voice and any track:
// - under speech, the bed is at least 25 LU under the narration (EBU R128, loudness.ts): the
//   voice stays clear;
// - with no duck (a long pause), the bed is louder than under speech: the duck works;
// - the duck in the pause after the heading is within 1.5 dB of the duck in the pauses between
//   the paragraphs: the bed does not swell after a heading;
// - each set of the arc is louder than the set before it: the arc adds instruments.
// It gets the weight file and the stems as the CLI does (assets.ts: the asset cache, downloaded on
// first use). It runs the model. `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { TRACKS, videoRun } from "@beff/aula";
import {
  type DrawnTimeline,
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
import { fixtureVideo } from "./fixture-video.ts";
import { loudness } from "./loudness.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const PROJECT = path.join(ROOT, "fixtures/pages/a-long-music-video");

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});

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

/** The seconds of sound that the engine keeps before the first sound and after the last sound of a
 * cue (`LEAD_MARGIN` and `TRAIL_MARGIN` of crates/aula-script/src/pace.rs). */
const LEAD_MARGIN = 0.15;
const TRAIL_MARGIN = 0.2;

/** The root mean square of `x`. */
const rms = (x: Float32Array): number => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

test(
  "the bed is under the narration, ducks, does not swell after the heading, and grows with the arc",
  { timeout: 1_200_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    const MIX = getEngine(tested).site.catalog().mix;
    await using _lazies = Lazy.scope();
    const loaded = await fixtureVideo(capabilities, ROOT, path.dirname(PROJECT), path.basename(PROJECT));
    const project = loaded.video;
    if (project.music === false) throw new Error("the long music fixture has no music");
    const script = narrationScript(tested, project, texts(project, loaded.host));
    // Chapter 1: the first chapter after the title, with its heading card and its paragraphs.
    const cues = script[1] ?? [];
    expect(cues.length).toBeGreaterThan(2);
    const narrator = voiceNarrator(voiceBag(sharedStorage), "aula/george", "en");
    const speeches: Speech[] = [];
    for (const cue of cues) speeches.push(await narrator.speak(cue.words, cue));
    const { narration } = narratedChapter(tested, cues, speeches);
    const rate = narration.sampleRate;

    const { seed } = project.music;
    // The timeline of the chapter with no wait and no clip: each speech at its place in the
    // narration, in one piece.
    const places = narration.cues.map((cue) => {
      const length = cue.endFrame - cue.speechStartFrame;
      return {
        at: cue.speechStartFrame,
        samples: length,
        pieces: [{ from: 0, at: cue.speechStartFrame, samples: length }],
      };
    });
    const timeline: DrawnTimeline = {
      sampleRate: rate,
      samples: narration.endFrame,
      frames: 0,
      narration,
      cues: places,
      clips: [],
      moves: new Uint32Array(),
      width: 854,
      height: 480,
      cardFrame: 0,
      stills: [],
      paragraphs: [],
    };
    // The narration alone: each speech at its place.
    const samples = new Float32Array(narration.endFrame);
    for (const [i, place] of places.entries()) samples.set(speeches[i]?.samples ?? [], place.at);

    // The spans of the bed: the speech of each cue (the first one, the heading, is a card).
    const spans = places.map((place, i) => ({
      start: place.at,
      end: place.at + place.samples,
      kind: i === 0 ? "card" : "speech",
    }));
    // The sound of each speech: its span without its two margins (`LEAD_MARGIN` before its first
    // sound and `TRAIL_MARGIN` after its last sound). The bed ducks under the margins too, but they
    // are not voice.
    const lead = Math.round(LEAD_MARGIN * rate);
    const trail = Math.round(TRAIL_MARGIN * rate);
    const speech = spans
      .filter((span) => span.kind === "speech")
      .map((span) => ({ start: span.start + lead, end: span.end - trail }));
    const voice = loudness(inside(samples, speech), rate);

    /** The levels of `bed` when the chapter is chapter `index` of 8, which plays one set of the
     * arc: the LU under the narration under speech and with no duck, and the swell after the
     * heading. The true peak of the mix is checked by
     * true-peak.test.ts. */
    const levels = (bed: ReturnType<typeof loadMusicBed>, index: number) => {
      const music = bed.chapter(timeline, index, 8).subarray(0, samples.length);
      // The same chapter with no speech: the bed with no duck. The first 2 seconds are its crossfade in.
      const full = bed
        .chapter({ ...timeline, narration: { ...narration, cues: [] }, cues: [] }, index, 8)
        .subarray(0, samples.length);
      const up = full.subarray(2 * rate);
      const under = voice - loudness(inside(music, speech), rate);
      const pause = voice - loudness(up, rate);
      // The duck in each pause between two spans: the bed there over the bed with no duck, in dB.
      const ducks = spans.slice(1).map((span, i) => {
        const from = spans[i]?.end ?? 0;
        return 20 * Math.log10(rms(music.subarray(from, span.start)) / rms(full.subarray(from, span.start)));
      });
      const [afterHeading = 0, ...between] = ducks;
      const median = between.toSorted((a, b) => a - b)[Math.floor(between.length / 2)] ?? 0;
      return { under, pause, swell: afterHeading - median, pauses: between.length };
    };

    console.log(`music-level: narration ${voice.toFixed(1)} LUFS`);
    for (const track of TRACKS) {
      const bed = loadMusicBed(
        tested,
        track,
        await musicStems(voiceBag(sharedStorage), pickBed(tested, track, seed).files),
        MIX,
      );
      const all = levels(bed, 4);
      const pulse = levels(bed, 2);
      const low = levels(bed, 1);
      const sets: [string, ReturnType<typeof levels>][] = [
        [`${track}: all four`, all],
        [`${track}: pad+bass+pulse`, pulse],
        [`${track}: pad+bass`, low],
      ];
      for (const [name, set] of sets) {
        console.log(
          `music-level: ${name}: bed ${set.under.toFixed(1)} LU under in speech, ${set.pause.toFixed(1)} LU under with no duck`,
        );
        console.log(
          `music-level: ${name}: swell after the heading ${set.swell.toFixed(1)} dB (median of ${String(set.pauses)} pauses)`,
        );
      }

      for (const set of [all, pulse, low]) {
        expect(set.under).toBeGreaterThanOrEqual(25);
        expect(set.pause).toBeLessThan(set.under);
        expect(set.pauses).toBeGreaterThan(0);
        expect(Math.abs(set.swell)).toBeLessThanOrEqual(1.5);
      }
      // A louder set is fewer LU under the narration.
      expect(all.under).toBeLessThan(pulse.under);
      expect(pulse.under).toBeLessThan(low.under);
      expect(all.pause).toBeLessThan(pulse.pause);
      expect(pulse.pause).toBeLessThan(low.pause);
    }
  },
);

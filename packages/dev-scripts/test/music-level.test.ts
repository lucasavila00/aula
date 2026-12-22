// The level of the music bed under the narration, measured on one chapter of a fixture for each of
// two voices of aula: the long music fixture in English (`fixtures/pages/a-long-music-video`), and
// the Portuguese fixture (`fixtures/language-pt-br`). The English voice also speaks its chapter 6 dB
// louder and 6 dB quieter. The bed is the takes of one seed in
// each track of the pinned library. The chapter is measured once for each set of the arc of the instruments: chapter 1
// of 8 (the pad and the bass), chapter 2 of 8 (and the pulse) and chapter 4 of 8 (all four). The
// loudness is EBU R128 (loudness.ts, not the measure of the engine). The checks have no value of a
// voice or of a track:
// - under speech, the bed is as many LU under the narration as the mix
//   says (`underVoiceLu`), within 1.5 LU, for each voice and each loudness;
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
import type { RepositoryModulesCapability } from "../../aula-cli/src/capabilities.ts";
import { nodeModules } from "../../aula-cli/src/node-modules.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
/** The seed of the bed. */
const SEED = "warm-field";

const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
  repositoryModules: nodeModules,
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

/** The voices, the chapter that each one speaks, and the gains of its sound in dB. */
const VOICES = [
  {
    voice: "aula/george",
    language: "en",
    folder: "fixtures/pages",
    video: "a-long-music-video",
    chapter: 1,
    gains: [0, 6, -6],
  },
  {
    voice: "aula/dora-pt",
    language: "pt-br",
    folder: "fixtures/language-pt-br",
    video: "language-pt-br",
    chapter: 2,
    gains: [0],
  },
] as const;

test.each(VOICES)(
  "$voice: the bed is as far under it as the mix says, ducks, does not swell after the heading, and grows with the arc",
  { timeout: 1_200_000 },
  async ({ voice: id, language, folder, video, chapter, gains }) => {
    await using _run = await videoRun(await nodeEngine());
    const MIX = getEngine(tested).site.catalog().mix;
    await using _lazies = Lazy.scope();
    const loaded = await fixtureVideo(capabilities, ROOT, path.join(ROOT, folder), video);
    // The heading card of the chapter and its paragraphs.
    const cues = narrationScript(tested, loaded.video, texts(loaded.video, loaded.host))[chapter] ?? [];
    expect(cues.length).toBeGreaterThan(2);
    const beds = [];
    for (const track of TRACKS) {
      const stems = await musicStems(voiceBag(sharedStorage), pickBed(tested, track, SEED).files);
      beds.push({ track, bed: loadMusicBed(tested, track, stems, MIX) });
    }
    const narrator = voiceNarrator(voiceBag(sharedStorage), id, language);
    const spoken: Speech[] = [];
    for (const cue of cues) spoken.push(await narrator.speak(cue.words, cue));
    for (const gain of gains) {
      const speeches = spoken.map((speech) => ({
        ...speech,
        samples: speech.samples.map((x) => x * 10 ** (gain / 20)),
      }));
      const { narration } = narratedChapter(tested, cues, speeches);
      const rate = narration.sampleRate;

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
      const sounds = speeches.map((speech) => speech.samples);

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
        const music = bed.chapter(timeline, sounds, index, 8).subarray(0, samples.length);
        // The same chapter with no span of speech: the bed with no duck, at the same level. The first 2 seconds are its crossfade in.
        const full = bed
          .chapter({ ...timeline, cues: places.map((place) => ({ ...place, pieces: [] })) }, sounds, index, 8)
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

      const name = `${id} at ${String(gain)} dB`;
      console.log(`music-level: ${name}: narration ${voice.toFixed(1)} LUFS`);
      for (const { track, bed } of beds) {
        const all = levels(bed, 4);
        const pulse = levels(bed, 2);
        const low = levels(bed, 1);
        const sets: [string, ReturnType<typeof levels>][] = [
          [`${name}: ${track}: all four`, all],
          [`${name}: ${track}: pad+bass+pulse`, pulse],
          [`${name}: ${track}: pad+bass`, low],
        ];
        for (const [title, set] of sets) {
          console.log(
            `music-level: ${title}: bed ${set.under.toFixed(1)} LU under in speech, ${set.pause.toFixed(1)} LU under with no duck`,
          );
          console.log(
            `music-level: ${title}: swell after the heading ${set.swell.toFixed(1)} dB (median of ${String(set.pauses)} pauses)`,
          );
        }

        for (const set of [all, pulse, low]) {
          expect(Math.abs(set.under - MIX.underVoiceLu)).toBeLessThanOrEqual(1.5);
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
    }
  },
);

// The cut of each sentence keeps the quiet sound around it (#1075): soft onsets (/h/, /f/, /s/,
// /ʃ/, a vowel) and the decay of the last sound. The test speaks sentences with soft onsets and
// soft ends with aula-voice, and makes the raw audio of each sentence with
// the same model. For each sentence, every 10 ms frame of the raw audio above -60 dBFS is inside the
// kept samples, the samples of the span of sound are not changed, and the speech has exactly
// `LEAD_MARGIN` before its first sound and `TRAIL_MARGIN` after its last sound. The same sentence gives
// the same samples and word times in a new narrator. A wait
// for the first word of a later sentence (#1084) comes before the margin of that sentence, so the
// silence never splits a soft onset from its word. The voice has no equalizer here: the
// equalizer is after the cut, and it changes each sample.
//
// It gets the models as the CLI does (assets.ts: the asset cache, downloaded on first use). It
// runs the models. `pnpm test` runs it with the narration tests.

import { createHash } from "node:crypto";

import type { Capabilities } from "@beff/diy";
import { getEngine, type AssetsCapability, memoryStorage, type RunStorage, type ScriptCue } from "aula-engine";
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { cueSpeech, liveNarrator, narratedChapter } from "aula-voice";
import { type VoiceBag, voiceBag, withoutEqualizer } from "../assets.ts";
import { spokenSamples } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** Sentences with soft onsets and soft ends. */
const SENTENCES = ["He has a plan.", "Five steps follow.", "Shapes move.", "All of it.", "So the model learns."];

const RATE = 24_000;
/** Samples of a 10 ms frame. */
const FRAME = RATE / 100;
/** -60 dBFS: the level of the quiet sound that must stay. */
const QUIET = 10 ** (-60 / 20);
/** -40 dBFS: the level of sound of the engine's pace (crates/aula-script/src/pace.rs). */
const SOUND = 10 ** (-40 / 20);
/** The seconds that the engine keeps before the first sound and after the last sound of a
 * sentence (`LEAD_MARGIN` and `TRAIL_MARGIN` of crates/aula-script/src/pace.rs). */
const LEAD_MARGIN = 0.15;
const TRAIL_MARGIN = 0.2;

/** The SHA-256 of the samples of `x`. */
const hash = (x: Float32Array): string => createHash("sha256").update(new Uint8Array(x.buffer)).digest("hex");

/** The first and the last sample of the 10 ms frames of `raw` above -60 dBFS RMS. */
function quietSpan(raw: Float32Array): { start: number; end: number } {
  let start = -1;
  let end = -1;
  for (let at = 0; at + FRAME <= raw.length; at += FRAME) {
    let power = 0;
    for (let i = at; i < at + FRAME; i++) power += (raw[i] ?? 0) ** 2;
    if (Math.sqrt(power / FRAME) > QUIET) {
      if (start < 0) start = at;
      end = at + FRAME;
    }
  }
  return { start, end };
}

/** The span of sound of `audio`, measured as the engine's pace does (`sound_span` of
 * crates/aula-script/src/pace.rs): from the start of its first 10 ms frame above -40 dBFS RMS to
 * the end of its last one (a last frame that is shorter counts too). Null with no sound. */
function soundSpan(audio: Float32Array): { start: number; end: number } | null | undefined {
  let start = -1;
  let end = -1;
  for (let at = 0; at < audio.length; at += FRAME) {
    const last = Math.min(at + FRAME, audio.length);
    let power = 0;
    for (let i = at; i < last; i++) power += (audio[i] ?? 0) ** 2;
    if (Math.sqrt(power / (last - at)) > SOUND) {
      if (start < 0) start = at;
      end = last;
    }
  }
  return start < 0 ? null : { start, end };
}

/** The bag of the live voice with no equalizer (`withoutEqualizer`). */
function plainVoice(runStorage: RunStorage): VoiceBag {
  const bag = voiceBag(runStorage);
  const hosted: typeof bag.assets.hosted = async (file) => {
    const got = await bag.assets.hosted(file);
    if (got._tag === "Left" || !file.name.endsWith(".avw")) return got;
    return { ...got, right: withoutEqualizer(got.right) };
  };
  return { ...bag, assets: { ...bag.assets, hosted } };
}

/** The raw audio of one sentence of the live voice of English: the model calls for
 * the token batches of the sentence (with the pad token at both ends, one after the other). */
async function rawSound(capabilities: Capabilities<AssetsCapability>): Promise<(text: string) => Float32Array> {
  const { site, tts } = getEngine(tested);
  const english = site.voiceFiles("en")[0];
  if (english == null) throw new Error("the live voice of English has no weight file");
  const weights = await capabilities.assets.hosted(english);
  if (weights._tag === "Left") throw new Error(weights.left);
  const model = tts.TtsModel.load(weights.right);
  return (text) => {
    const calls = tts
      .tokenBatches(text, "en", [])
      .map(({ ids }) => model.speak(Uint32Array.from([0, ...ids, 0]), {}).audio);
    const out = new Float32Array(calls.reduce((sum, call) => sum + call.length, 0));
    let at = 0;
    for (const call of calls) {
      out.set(call, at);
      at += call.length;
    }
    return out;
  };
}

test(
  "the cut keeps the quiet sound around each sentence and changes no sample of its sound",
  { timeout: 600_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    await using ownStorage = memoryStorage();
    const bag = plainVoice(ownStorage);
    const audioOf = await rawSound(bag);
    const narrator = liveNarrator(bag, "en");
    const lead = Math.round(LEAD_MARGIN * RATE);
    const trail = Math.round(TRAIL_MARGIN * RATE);
    for (const sentence of SENTENCES) {
      const speech = await narrator.speak({ words: sentence.split(" "), plain: sentence });
      const audio = audioOf(sentence);
      const span = soundSpan(audio);
      if (!span) throw new Error(`no sound in ${sentence}`);
      const quiet = quietSpan(audio);
      console.log(
        `sound-margins: ${JSON.stringify(sentence)}: sound above -60 dBFS ${String(((span.start - quiet.start) / RATE) * 1000)} ms before the first sound and ${String(((quiet.end - span.end) / RATE) * 1000)} ms after the last sound`,
      );
      // Exactly the two margins around the sound.
      expect(speech.samples.length).toBe(lead + span.end - span.start + trail);
      // Every frame above -60 dBFS is inside the kept samples.
      expect(quiet.start).toBeGreaterThanOrEqual(span.start - lead);
      expect(quiet.end).toBeLessThanOrEqual(span.end + trail);
      // No sample of the sound changes.
      expect(hash(speech.samples.slice(lead, lead + span.end - span.start))).toBe(
        hash(audio.slice(span.start, span.end)),
      );
    }
    // The same sentence in a new narrator (the values of another run): the same samples and word times.
    const sentence = { words: ["Shapes", "move."], plain: "Shapes move." };
    const speech = await narrator.speak(sentence);
    await using other = memoryStorage();
    const again = await liveNarrator(plainVoice(other), "en").speak(sentence);
    expect(hash(again.samples)).toBe(hash(speech.samples));
    expect(again.words).toEqual(speech.words);
  },
);

test(
  "a wait at the first word of a later sentence comes before the margin of that sentence",
  { timeout: 600_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    await using ownStorage = memoryStorage();
    const narrator = liveNarrator(plainVoice(ownStorage), "en");
    const lead = Math.round(LEAD_MARGIN * RATE);
    // Two sentences with soft onsets: the wait placement is the same for every sentence.
    for (const second of SENTENCES.slice(0, 2)) {
      const words = ["It", "runs.", ...second.split(" ")];
      const cue: ScriptCue = {
        text: words.join(" "),
        words,
        plain: words,
        sentences: Uint32Array.of(0, 2),
        sentencePause: 1,
        kind: "paragraph",
        pause: 0,
      };
      const speech = await cueSpeech(tested, cue, (sentence) => narrator.speak(sentence));
      const narrated = narratedChapter(tested, [cue], [speech]);
      const { narration } = narrated;
      const samples = spokenSamples(narrated);
      const start = narration.cues[0]?.sentences[1];
      if (start?.word !== 2) throw new Error("no start of the second sentence");
      // The first word of the second sentence is after the start of its samples.
      expect(narration.cues[0]?.words[2]?.startFrame).toBeGreaterThan(start.startFrame);
      // One second of wait there, as the engine puts it for a move.
      const wait = { sample: start.startFrame, samples: RATE };
      // The chapter with the wait: silence at its sample, as the engine places the pieces of the
      // speech around a wait.
      const heard = new Float32Array(samples.length + wait.samples);
      heard.set(samples.subarray(0, wait.sample));
      heard.set(samples.subarray(wait.sample), wait.sample + wait.samples);
      // Before the wait: the pause, with no sound above -60 dBFS.
      expect(quietSpan(heard.slice(wait.sample - lead, wait.sample)).start).toBe(-1);
      // After the wait: exactly the margin, then the first sound of the second sentence.
      const after = heard.slice(wait.sample + wait.samples);
      expect(soundSpan(after)?.start).toBe(lead);
    }
  },
);

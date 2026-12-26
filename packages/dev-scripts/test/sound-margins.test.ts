// The cut of each sentence of a voice of aula is at its sound tokens (ADR 59). In each language,
// the predicted time of a sentence is the time of its audio: the same length and the same word times, to the
// sample. The cut keeps the quiet sound around the sentence (#1075): soft onsets (/h/, /f/, /s/, /ʃ/, a vowel)
// and the decay of the last sound. The test speaks sentences with soft onsets and soft ends, and makes the raw
// audio of each one with the same model: every 10 ms frame of the raw audio above -60 dBFS is inside the kept
// samples, and these samples are not changed. The same sentence gives the same samples and word times in a new
// narrator. A wait for the first word of a later sentence (#1084) comes before the margin of that sentence, so
// the silence never splits a soft onset from its word. The voice has no equalizer here: the equalizer is after
// the cut, and it changes each sample.
//
// It gets the models as the CLI does (assets.ts: the asset cache, downloaded on first use). It
// runs the models. `pnpm test` runs it with the narration tests.

import { createHash } from "node:crypto";

import type { Capabilities } from "@beff/diy";
import { getEngine, type AssetsCapability, memoryStorage, type RunStorage, type ScriptCue } from "aula-engine";
import { type NarrationLanguage, videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { cueSpeech, liveNarrator, narratedChapter } from "aula-voice";
import { type VoiceBag, voiceBag, withoutEqualizer } from "../assets.ts";
import { spokenSamples } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** Sentences with soft onsets and soft ends. */
const SENTENCES = {
  en: ["He has a plan.", "Five steps follow.", "Shapes move.", "All of it.", "So the model learns."],
  // The sound of a nasal end goes on for up to 0.28 s after its last token.
  "pt-BR": ["Isso faz sentido.", "Fomos felizes.", "A chave é essa.", "Capim.", "Bom?", "Um."],
  es: ["Hay seis pasos.", "Fuimos felices.", "La clave es esa."],
} as const satisfies Record<NarrationLanguage, readonly string[]>;

const RATE = 24_000;
/** Samples of a 10 ms frame. */
const FRAME = RATE / 100;
/** -60 dBFS: the level of the quiet sound that must stay. */
const QUIET = 10 ** (-60 / 20);
/** The seconds that the engine keeps before the first sound token of a sentence (`LEAD_MARGIN` of
 * crates/aula-script/src/pace.rs). */
const LEAD_MARGIN = 0.15;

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

/** The place of `inner` in `whole`: the lag where they are the same samples, or -1. */
function placeOf(inner: Float32Array, whole: Float32Array): number {
  for (let lag = 0; lag + inner.length <= whole.length; lag++) {
    if (inner.every((value, i) => value === whole[lag + i])) return lag;
  }
  return -1;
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

/** The raw audio of one sentence of the live voice of `language`: the model calls for
 * the token batches of the sentence (with the pad token at both ends, one after the other), then a second of
 * silence: the speech has silence where the audio is shorter. */
async function rawSound(
  capabilities: Capabilities<AssetsCapability>,
  language: NarrationLanguage,
): Promise<(text: string) => Float32Array> {
  const { site, tts } = getEngine(tested);
  const file = site.voiceFiles(language)[0];
  if (file == null) throw new Error(`the live voice of ${language} has no weight file`);
  const weights = await capabilities.assets.hosted(file);
  if (weights._tag === "Left") throw new Error(weights.left);
  const model = tts.TtsModel.load(weights.right);
  return (text) => {
    const calls = tts
      .tokenBatches(text, language, [])
      .map(({ ids }) => model.speak(Uint32Array.from([0, ...ids, 0]), {}).audio);
    const out = new Float32Array(calls.reduce((sum, call) => sum + call.length, RATE));
    let at = 0;
    for (const call of calls) {
      out.set(call, at);
      at += call.length;
    }
    return out;
  };
}

test.for(["en", "pt-BR", "es"] as const)(
  "%s: the predicted time is the time of the audio, and the cut keeps the quiet sound around each sentence",
  { timeout: 600_000 },
  async (language) => {
    await using _run = await videoRun(await pageEngine());
    await using ownStorage = memoryStorage();
    const bag = plainVoice(ownStorage);
    const narrator = liveNarrator(bag, language);
    const audioOf = await rawSound(bag, language);
    for (const plain of SENTENCES[language]) {
      const sentence = { words: plain.split(" "), plain };
      const speech = await narrator.speak(sentence);
      const time = await narrator.predict(sentence);
      if (time.tag !== "time") throw new Error(`no time of ${plain}`);
      expect(speech.samples.length).toBe(time.val.speech.samples);
      expect([...speech.words]).toEqual([...time.val.words]);
      // The kept samples are those of the raw audio, but for the fades: their outer 10 ms.
      const audio = audioOf(plain);
      const quiet = quietSpan(audio);
      const at = placeOf(speech.samples.slice(FRAME, speech.samples.length - FRAME), audio);
      expect(at).toBeGreaterThanOrEqual(0);
      // Every frame above -60 dBFS is inside them.
      expect(quiet.start).toBeGreaterThanOrEqual(at);
      expect(quiet.end).toBeLessThanOrEqual(at + speech.samples.length - 2 * FRAME);
    }
  },
);

test("a sentence gives the same speech in a new narrator", { timeout: 600_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  await using ownStorage = memoryStorage();
  const narrator = liveNarrator(plainVoice(ownStorage), "en");
  // The new narrator has the values of another run.
  const sentence = { words: ["Shapes", "move."], plain: "Shapes move." };
  const speech = await narrator.speak(sentence);
  await using other = memoryStorage();
  const again = await liveNarrator(plainVoice(other), "en").speak(sentence);
  expect(hash(again.samples)).toBe(hash(speech.samples));
  expect(again.words).toEqual(speech.words);
});

test(
  "a wait at the first word of a later sentence comes before the margin of that sentence",
  { timeout: 600_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    await using ownStorage = memoryStorage();
    const narrator = liveNarrator(plainVoice(ownStorage), "en");
    const lead = Math.round(LEAD_MARGIN * RATE);
    // Two sentences with soft onsets: the wait placement is the same for every sentence.
    for (const second of SENTENCES.en.slice(0, 2)) {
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
      // The first word of the second sentence is after the margin.
      expect(narration.cues[0]?.words[2]?.startFrame).toBe(start.startFrame + lead);
      // One second of wait there, as the engine puts it for a move.
      const wait = { sample: start.startFrame, samples: RATE };
      // The chapter with the wait: silence at its sample, as the engine places the pieces of the
      // speech around a wait.
      const heard = new Float32Array(samples.length + wait.samples);
      heard.set(samples.subarray(0, wait.sample));
      heard.set(samples.subarray(wait.sample), wait.sample + wait.samples);
      // Before the wait: the pause, with no sound above -60 dBFS.
      expect(quietSpan(heard.slice(wait.sample - lead, wait.sample)).start).toBe(-1);
      // After the wait: all the sound of the second sentence, with its soft onset.
      expect(quietSpan(heard.slice(wait.sample + wait.samples)).start).toBeGreaterThan(0);
    }
  },
);

// The voice of the aula program, in native code, against that of a page, in WebAssembly (`liveNarrator`). The kernels of the
// two add in another order, so the samples are not equal: the speech of each language has the same clock, and audio
// within the quality gates of a weight file (`GATES`). The phonemes come from the G2P of each one, so a word that the
// two read in another way changes the clock.
import * as fs from "node:fs/promises";

import { videoRun } from "@beff/aula";
import { getEngine, type NarrationLanguage, type Sentence } from "aula-engine";
import { pageEngine } from "aula-engine/test";
import { liveNarrator } from "aula-voice";
import { expect, test } from "vitest";

import { aula, newCache, NO_PROGRAMS, temporary } from "../../aula-cli/test/program/run.ts";
import { sharedStorage, voiceBag } from "../../dev-scripts/assets.ts";
import { difference, GATES, medianFrameSnr } from "../src/fixtures.ts";
import { logMelDifference } from "../src/mel.ts";

const TEXTS: readonly (readonly [NarrationLanguage, string])[] = [
  ["en", "One request, three layers."],
  ["en", "Why does the move wait until the first word of its paragraph, and not start before?"],
  ["pt-BR", "Por que a jogada espera a primeira palavra da sua frase?"],
  ["es", "¿Por qué espera la jugada a la primera palabra de su frase?"],
];

test("the program speaks as a page does", { tags: ["program"], timeout: 240_000 }, async () => {
  const tested = await pageEngine();
  await using _run = await videoRun(tested);
  await using temp = await temporary();
  const { site, tts } = getEngine(tested);
  const missing = TEXTS.flatMap(([language, plain]) => {
    const sentence: Sentence = { words: plain.split(" "), plain };
    return tts.siteSpeech(language, [["video", [site.defaultVoice(language)]]], [["video", [sentence]]]);
  });
  await fs.writeFile(temp.at("missing.json"), JSON.stringify(missing));
  const out = temp.at("out");
  const env = { ...NO_PROGRAMS, AULA_CACHE: await newCache(temp.at("cache")) };
  // The program speaks each of these voices itself: it calls no server.
  const args = ["narrate", temp.at("missing.json"), out, "--narrator-url", "http://127.0.0.1:9"];
  const ran = await aula(args, { cwd: temp.at(), out, input: "", env });
  expect([ran.code, ran.files.size]).toEqual([0, TEXTS.length]);

  const capabilities = voiceBag(sharedStorage);
  for (const { hash, key } of missing) {
    const native = tts.readSpeech(ran.files.get(hash) ?? new Uint8Array());
    // Both as a stored speech: its samples have 16 bits, and that rounding is most of what a silent margin has.
    const spoken = await liveNarrator(capabilities, key.language).speak(key.sentence);
    const page = tts.readSpeech(tts.speechBytes(spoken));
    expect([native.samples.length, [...native.words]]).toEqual([page.samples.length, [...page.words]]);
    const [ours, theirs] = [Float32Array.from(native.samples), Float32Array.from(page.samples)];
    const frames = medianFrameSnr(ours, theirs);
    const whole = difference(ours, theirs).snr;
    const mel = logMelDifference(ours, theirs);
    console.log(
      `${key.language}, ${String(ours.length)} samples: median frame SNR ${frames.toFixed(1)} dB, whole SNR ${whole.toFixed(1)} dB, log-mel ${mel.mean.toFixed(3)} / p99 ${mel.p99.toFixed(3)} dB`,
    );
    expect(frames).toBeGreaterThanOrEqual(GATES.medianFrameSnr);
    expect(whole).toBeGreaterThanOrEqual(GATES.wholeSnr);
    expect(mel.mean).toBeLessThanOrEqual(GATES.logMelMean);
    expect(mel.p99).toBeLessThanOrEqual(GATES.logMelP99);
  }
});

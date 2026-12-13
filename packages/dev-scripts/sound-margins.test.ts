// The cut of each sentence keeps the quiet sound around it (#1075): soft onsets (/h/, /f/, /s/,
// /ʃ/, a vowel) and the decay of the last sound. The test speaks sentences with soft onsets and
// soft ends with aula-voice and with one Phonon voice, and makes the raw audio of each sentence with
// the same model. For each sentence, every 10 ms frame of the raw audio above -60 dBFS is inside the
// kept samples, the samples of the span of sound are not changed, and the speech has exactly
// `LEAD_MARGIN` before its first sound and `TRAIL_MARGIN` after its last sound. The same cue gives
// the same samples and word times in a new narrator, and `time` gives the clock of `speak`. A wait
// for the first word of a later sentence (#1084) comes before the margin of that sentence, so the
// silence never splits a soft onset from its word.
//
// It reads the models from the models folder and never downloads (fetch-assets.ts puts them
// there). It runs the models. `pnpm test` runs it with the narration tests.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import { initG2p } from "@beff/aula-core/run";
import { LEAD_MARGIN, TRAIL_MARGIN } from "@beff/aula-core/text";
import { pick } from "../aula-core/src/pick.ts";
import { expect, test } from "vitest";

import {
  type AulaVoiceModel,
  joinChapter,
  type ScriptCue,
  speakAulaVoice,
  VOICES,
  withWaits,
} from "../aula-narration/src/index.ts";
import { phonemize } from "../aula-narration/src/narrator.ts";
import { aulaVoiceModel } from "../aula-narration/src/aula-voice-tts.ts";
import { type FsCapability, narratorParts, narrators } from "../aula-narration/src/node.ts";
import { soundSpan } from "../aula-narration/src/pace.ts";
import { phononLanguage, phononModel } from "../aula-narration/src/phonon.ts";
import { ASSETS, noDownload, PHONON_TEST_VOICE } from "./assets.ts";

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
const options = {
  fetch: noDownload,
  sleep: () => Promise.resolve(),
  cache: ASSETS,
  downloading: () => undefined,
  downloadTried: () => undefined,
};

/** Sentences with soft onsets and soft ends. */
const SENTENCES = ["He has a plan.", "Five steps follow.", "Shapes move.", "All of it.", "So the model learns."];

const RATE = 24_000;
/** Samples of a 10 ms frame. */
const FRAME = RATE / 100;
/** -60 dBFS: the level of the quiet sound that must stay. */
const QUIET = 10 ** (-60 / 20);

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

/** The raw audio of one sentence of each voice, from its own model: aula-voice's model calls for
 * the sentence (their pads included, one after the other), or Phonon's sound. */
async function rawSound(
  voice: "aula/aula" | typeof PHONON_TEST_VOICE,
): Promise<(text: string) => Promise<Float32Array>> {
  const parts = narratorParts(capabilities, options);
  if (voice === "aula/aula") {
    await initG2p();
    const real = await aulaVoiceModel(await parts.aulaVoice("en"));
    return async (text) => {
      const calls: Float32Array[] = [];
      const model: AulaVoiceModel = {
        speak: (...args) => {
          const spoken = real.speak(...args);
          calls.push(spoken.audio);
          return spoken;
        },
        durations: (...args) => real.durations(...args),
      };
      await speakAulaVoice({ model, phonemize, language: "en" }, text.split(" "), { sentences: [0], sentencePause: 0 });
      const out = new Float32Array(calls.reduce((sum, call) => sum + call.length, 0));
      let at = 0;
      for (const call of calls) {
        out.set(call, at);
        at += call.length;
      }
      return out;
    };
  }
  const entry = VOICES[voice];
  const [weights, tokenizer, config, file] = entry.files;
  if (!weights || !tokenizer || !config || !file) throw new Error(`the voice ${voice} has no files`);
  const model = phononModel([weights, tokenizer, config], phononLanguage(entry.language), {
    runtime: () => parts.phonon(),
    file: (pinned) => parts.file(pinned),
  });
  const id = await model.voice(file, voice);
  return (text) => model.sound(id, text, voice);
}

test.each(["aula/aula", PHONON_TEST_VOICE] as const)(
  "%s: the cut keeps the quiet sound around each sentence and changes no sample of its sound",
  { timeout: 600_000 },
  async (voice) => {
    const raw = await rawSound(voice);
    const narrator = narrators(capabilities, options).of(voice, "en");
    const lead = Math.round(LEAD_MARGIN * RATE);
    const trail = Math.round(TRAIL_MARGIN * RATE);
    for (const sentence of SENTENCES) {
      const words = sentence.split(" ");
      const text = { plain: words, sentences: [0], sentencePause: 1 };
      const speech = await narrator.speak(words, text);
      const audio = await raw(sentence);
      const span = soundSpan(audio, RATE);
      if (!span) throw new Error(`no sound in ${sentence}`);
      const quiet = quietSpan(audio);
      console.log(
        `sound-margins: ${voice} ${JSON.stringify(sentence)}: sound above -60 dBFS ${String(((span.start - quiet.start) / RATE) * 1000)} ms before the first sound and ${String(((quiet.end - span.end) / RATE) * 1000)} ms after the last sound`,
      );
      // Exactly the two margins around the sound.
      expect(speech.samples.length).toBe(lead + span.end - span.start + trail);
      // Every frame above -60 dBFS is inside the kept samples.
      expect(quiet.start).toBeGreaterThanOrEqual(span.start - lead);
      expect(quiet.end).toBeLessThanOrEqual(span.end + trail);
      // The samples of the one sentence start with the speech.
      expect(speech.sentences).toEqual([0]);
      // No sample of the sound changes.
      expect(hash(speech.samples.slice(lead, lead + span.end - span.start))).toBe(
        hash(audio.slice(span.start, span.end)),
      );
    }
    // The same cue in a new narrator: the same samples and word times, and the clock of `speak`.
    const words = "He has a plan. Shapes move.".split(" ");
    const text = { plain: words, sentences: [0, 4], sentencePause: 1 };
    const speech = await narrator.speak(words, text);
    const fresh = narrators(capabilities, options).of(voice, "en");
    const timing = await fresh.time(words, text);
    const again = await fresh.speak(words, text);
    expect(hash(again.samples)).toBe(hash(speech.samples));
    expect(again.words).toEqual(speech.words);
    expect(timing).toEqual({
      samples: again.samples.length,
      sampleRate: RATE,
      words: again.words,
      sentences: again.sentences,
      ...(again.spoken == null ? {} : pick(again, ["spoken"])),
    });
  },
);

test.each(["aula/aula", PHONON_TEST_VOICE] as const)(
  "%s: a wait at the first word of a later sentence comes before the margin of that sentence",
  { timeout: 600_000 },
  async (voice) => {
    const narrator = narrators(capabilities, options).of(voice, "en");
    const lead = Math.round(LEAD_MARGIN * RATE);
    for (const second of SENTENCES) {
      const words = ["It", "runs.", ...second.split(" ")];
      const cue: ScriptCue = {
        text: words.join(" "),
        words,
        plain: words,
        readers: words.map(() => ({ aula: false, phonon: false })),
        sentences: Uint32Array.of(0, 2),
        sentencePause: 1,
        kind: "paragraph",
        pause: 0,
      };
      const speech = await narrator.speak(words, cue);
      const { samples, narration } = joinChapter([cue], [speech]);
      const start = narration.cues[0]?.sentences[1];
      if (start?.word !== 2) throw new Error("no start of the second sentence");
      // The first word of the second sentence is after the start of its samples.
      expect(narration.cues[0]?.words[2]?.startFrame).toBeGreaterThan(start.startFrame);
      // One second of wait there, as the engine puts it for a move.
      const wait = { sample: start.startFrame, samples: RATE };
      const heard = withWaits(samples, [wait]);
      // Before the wait: the pause, with no sound above -60 dBFS.
      expect(quietSpan(heard.slice(wait.sample - lead, wait.sample)).start).toBe(-1);
      // After the wait: exactly the margin, then the first sound of the second sentence.
      const after = heard.slice(wait.sample + wait.samples);
      expect(soundSpan(after, RATE)?.start).toBe(lead);
    }
  },
);

// aula-voice gives the same word times in the CLI and in the browser, so the clock that `aula
// preview` draws on is the clock that plays. This test runs both on the same texts:
// - the CLI's narrator (`aulaVoice` of node.ts: the weight file from aula-voice's release)
//   and the browser's parts (the same engine, aula-voice-tts, and the same phonemizer, misaki). The word
//   times and the length must be equal (`time` is `speak` without the samples), and the word
//   times are kept as a snapshot. The times come from the model's own durations (`alignWords`).
// It reads the weight file from the models folder and never downloads (fetch-assets.ts puts the
// release files there). It runs the model. `pnpm test` runs it with the narration tests, after
// fetch-assets.ts.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import {
  AULA_VOICE_WEIGHTS,
  AULA_VOICE_WEIGHTS_ES,
  AULA_VOICE_WEIGHTS_PT,
  britishPhonemizer,
  KOKORO_VOCAB,
  portuguesePhonemizer,
  spanishPhonemizer,
  speakAulaVoice,
  timingOf,
} from "../../aula-narration/src/index.ts";
import { words as wordsOf } from "../../aula-core/src/text.ts";
import { aulaVoiceModel } from "../../aula-narration/src/aula-voice-tts.ts";
import { aulaVoice, type FsCapability } from "../../aula-narration/src/node.ts";
import { ASSETS, noDownload } from "../assets.ts";

/** Texts as the script has them: a title, a heading, and paragraphs with
 * clauses, numbers, a question and a long sentence. The last one is longer than one model call
 * (250 tokens), so it is cut at its sentences. */
const TEXTS: string[] = [
  "From Request to Video.",
  "Words set the clock.",
  "A bank lends the deposits of savers to borrowers, plus interest.",
  "The engine draws each frame on the clock of the narration: 15 frames a second, 1280 by 720.",
  "Why does the move wait? It starts on the first word of its say, and not before.",
  "Each chapter is a list of items; each item is one call, and its text is a tagged template, which no formatter wraps, so a search for say prints the script of the whole video, line by line, with the place of each line in its file.",
  "A bank keeps only a part of its deposits as cash. It lends the rest to borrowers, and those loans become deposits at other banks. Those banks lend again, so the money supply grows. In 2023, a deposit insurance fund covered $250,000 per depositor, per bank. A run starts when many savers ask for their money at the same time.",
];

const capabilities = Capabilities.create<FsCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
});
/** The download and the files of the model, as the CLI gives them. */
const options = {
  fetch: noDownload,
  sleep: () => Promise.resolve(),
  cache: ASSETS,
  downloading: () => undefined,
  downloadTried: () => undefined,
};
const weights = path.join(ASSETS, AULA_VOICE_WEIGHTS.sha256, AULA_VOICE_WEIGHTS.path);

/** One short text in Brazilian Portuguese (#1429) and one in Latin American Spanish (#1418,
 * with `¿`), for the language cases below. The full pass of word times is the English one: the
 * equality of the CLI and browser clocks is generic machinery, and the forms of each language's
 * rules (numbers, amounts, file names) are pinned as tokens in `portuguese.test.ts` and
 * `spanish.test.ts` of aula-narration, with no model run. */

test("aula-voice gives the same word times in the CLI and in the browser", { timeout: 600_000 }, async () => {
  const cli = aulaVoice(capabilities, options, "en");
  // The CLI's narrator makes the weight file from the kept raw files; the browser's parts read it.
  await cli.time(["Warm", "up."], { plain: ["Warm", "up."], sentences: [0], sentencePause: 1 });
  const parts = {
    model: await aulaVoiceModel(new Uint8Array(readFileSync(weights))),
    phonemize: britishPhonemizer(new Set(KOKORO_VOCAB.keys()), {}),
    language: "en" as const,
  };
  const clocks = [];
  for (const text of TEXTS) {
    const words = wordsOf(text);
    // Each text is paced as one sentence: the pace is the same in the CLI and in the browser.
    const cue = { plain: words, sentences: [0], sentencePause: 1 };
    const a = await cli.time(words, cue);
    // `time` is `speak` without the samples, in the CLI and in the browser.
    const spoken = await speakAulaVoice(parts, words, cue);
    if (spoken._tag === "Left") throw new Error("no speech");
    expect({ text, clock: timingOf(spoken.right) }).toEqual({ text, clock: a });
    // Each word is inside the speech, and the words are in order.
    let last = 0;
    for (const word of a.words ?? []) {
      expect(word.start).toBeGreaterThanOrEqual(last);
      expect(word.end).toBeGreaterThanOrEqual(word.start);
      last = word.start;
    }
    expect(last).toBeLessThanOrEqual(a.samples / a.sampleRate);
    // Snapshot the speech clock only: `cue` is for notes, not the times of the words.
    const { cue: _cue, ...clock } = a;
    clocks.push({ text, clock });
  }
  expect(clocks).toMatchSnapshot();

  // One short cue for each other language (pt-BR #1429, es-419 #1418): its CLI narrator and
  // the browser's parts (its model and its phonemizer) give the same word times on the pipe of
  // that language. The full text pass above is English; what differs in pt-BR and es-419 is the
  // phonemizer and the model, and one cue through each proves that pipe end to end.
  for (const { language, weightFile, phonemizer, warm, text } of [
    {
      language: "pt-BR" as const,
      weightFile: AULA_VOICE_WEIGHTS_PT,
      phonemizer: portuguesePhonemizer,
      warm: ["Aquecer", "a", "voz."],
      text: "Por que o backend demora 50 ms para responder?",
    },
    {
      language: "es-419" as const,
      weightFile: AULA_VOICE_WEIGHTS_ES,
      phonemizer: spanishPhonemizer,
      warm: ["Calentar", "la", "voz."],
      text: "¿Por qué el backend tarda 50 ms en responder?",
    },
  ]) {
    const localCli = aulaVoice(capabilities, options, language);
    await localCli.time(warm, { plain: warm, sentences: [0], sentencePause: 1 });
    const localParts = {
      model: await aulaVoiceModel(new Uint8Array(readFileSync(path.join(ASSETS, weightFile.sha256, weightFile.path)))),
      phonemize: phonemizer(new Set(KOKORO_VOCAB.keys()), {}),
      language,
    };
    const words = wordsOf(text);
    const cue = { plain: words, sentences: [0], sentencePause: 1 };
    const a = await localCli.time(words, cue);
    const spoken = await speakAulaVoice(localParts, words, cue);
    if (spoken._tag === "Left") throw new Error("no speech");
    expect({ text, clock: timingOf(spoken.right) }).toEqual({ text, clock: a });
    let last = 0;
    for (const word of a.words ?? []) {
      expect(word.start).toBeGreaterThanOrEqual(last);
      expect(word.end).toBeGreaterThanOrEqual(word.start);
      last = word.start;
    }
    expect(last).toBeLessThanOrEqual(a.samples / a.sampleRate);
    console.log(`same-times ${language}: 1 text`);
  }
});

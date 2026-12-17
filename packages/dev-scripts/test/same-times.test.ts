// aula-voice gives the same word times in the CLI and in the browser, so the clock that `aula
// preview` draws on is the clock that plays. This test runs both on the same texts:
// - the CLI's narrator (`aulaVoice` of node.ts: the weight file from aula-voice's release)
//   and the browser's call (`speakCue`: the same engine call of a cue, on the same weight file).
//   The word times and the length must be equal (`time` is `speak` without the samples), and the
//   word times are kept as a snapshot. The times come from the model's own durations (the word
//   alignment of the engine), in samples.
// It gets the weight file as the CLI does (assets.ts: the asset cache, downloaded on first use).
// It runs the model. `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import {
  AULA_VOICE_WEIGHTS,
  AULA_VOICE_WEIGHTS_ES,
  AULA_VOICE_WEIGHTS_PT,
  speakCue,
  timingOf,
  aulaVoiceModel,
} from "aula-voice";
import {
  fault,
  type PinnedFile,
  words as wordsOf,
  Lazy,
  type RunStorageCapability,
  type AssetsCapability,
  getG2pMemoized,
  memoryStorage,
} from "aula-engine";
import { aulaVoice, cachedAsset, type FsCapability } from "aula-voice/node";
import { ASSETS, TEST_DOWNLOAD } from "../assets.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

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

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});
/** The download and the files of the model, as the CLI gives them. */
const options = TEST_DOWNLOAD;
/** The place of `file` in the asset cache. */
const kept = (file: PinnedFile): string =>
  cachedAsset(ASSETS, engine.site.hostedFiles([file])[0] ?? fault(`no place for ${file.name}`));
const weights = kept(AULA_VOICE_WEIGHTS);

/** One short text in Brazilian Portuguese (#1429) and one in Spanish (#1418,
 * with `¿`), for the language cases below. The full pass of word times is the English one: the
 * equality of the CLI and browser clocks is generic machinery, and the forms of each language's
 * rules (numbers, amounts, file names) are pinned as tokens in `portuguese.test.ts` and
 * `spanish.test.ts` of aula-voice, with no model run. */

test("aula-voice gives the same word times in the CLI and in the browser", { timeout: 600_000 }, async () => {
  await using lazies = Lazy.scope();
  await using runStorage = memoryStorage();
  const cli = aulaVoice({ ...capabilities, runStorage }, options, "en");
  // The CLI's narrator makes the weight file from the kept raw files; the browser's call reads it.
  await cli.time(["Warm", "up."], { plain: ["Warm", "up."], sentences: [0], sentencePause: 1 });
  const model = aulaVoiceModel(engine, new Uint8Array(readFileSync(weights)));
  const clocks = [];
  for (const text of TEXTS) {
    const words = wordsOf(engine, text);
    // Each text is paced as one sentence: the pace is the same in the CLI and in the browser.
    const cue = { plain: words, sentences: [0], sentencePause: 1 };
    const a = await cli.time(words, cue);
    // `time` is `speak` without the samples, in the CLI and in the browser.
    const spoken = speakCue(model, "en", words, cue);
    if (spoken._tag === "Left") throw new Error("no speech");
    expect({ text, clock: timingOf(spoken.right) }).toEqual({ text, clock: a });
    // Each word starts inside the speech (a sample), and the words are in order.
    let last = 0;
    for (const word of a.words ?? []) {
      expect(word).toBeGreaterThanOrEqual(last);
      last = word;
    }
    expect(last).toBeLessThanOrEqual(a.samples);
    // Snapshot the speech clock only: `cue` is for notes, not the times of the words.
    const { cue: _cue, ...clock } = a;
    clocks.push({ text, clock });
  }
  expect(clocks).toMatchSnapshot();

  // One short cue for each other language (pt-BR #1429, es #1418): its CLI narrator and
  // the browser's call (its model) give the same word times in that language. The full text pass
  // above is English; what differs in pt-BR and es is the G2P and the model, and one cue through
  // each proves that language end to end.
  for (const { language, weightFile, warm, text } of [
    {
      language: "pt-BR" as const,
      weightFile: AULA_VOICE_WEIGHTS_PT,
      warm: ["Aquecer", "a", "voz."],
      text: "Por que o backend demora 50 ms para responder?",
    },
    {
      language: "es" as const,
      weightFile: AULA_VOICE_WEIGHTS_ES,
      warm: ["Calentar", "la", "voz."],
      text: "¿Por qué el backend tarda 50 ms en responder?",
    },
  ]) {
    const localCli = aulaVoice({ ...capabilities, runStorage }, options, language);
    await localCli.time(warm, { plain: warm, sentences: [0], sentencePause: 1 });
    const localModel = aulaVoiceModel(engine, new Uint8Array(readFileSync(kept(weightFile))));
    const words = wordsOf(engine, text);
    const cue = { plain: words, sentences: [0], sentencePause: 1 };
    const a = await localCli.time(words, cue);
    const spoken = speakCue(localModel, language, words, cue);
    if (spoken._tag === "Left") throw new Error("no speech");
    expect({ text, clock: timingOf(spoken.right) }).toEqual({ text, clock: a });
    let last = 0;
    for (const word of a.words ?? []) {
      expect(word).toBeGreaterThanOrEqual(last);
      last = word;
    }
    expect(last).toBeLessThanOrEqual(a.samples);
    console.log(`same-times ${language}: 1 text`);
  }
});

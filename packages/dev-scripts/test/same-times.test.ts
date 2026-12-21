// aula-voice gives the same word times in the CLI and in the browser, so the clock that `aula
// preview` draws on is the clock that plays. This test runs both on the same texts:
// - the CLI's narrator (`voiceNarrator`: the weight file from aula-voice's release)
//   and the browser's call (`speakCue`: the same engine call of a cue, on the same weight file).
//   The word times and the length must be equal (`time` is `speak` without the samples), and the
//   word times are kept as a snapshot. The times come from the model's own durations (the word
//   alignment of the engine), in samples.
// It gets the weight file as the CLI does (assets.ts: the asset cache, downloaded on first use).
// It runs the model. `pnpm test` runs it with the narration tests.

import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { speakCue, timingOf, aulaVoiceModel, voiceNarrator } from "aula-voice";
import {
  getEngine,
  catalogLanguage,
  catalogVoice,
  fault,
  getCatalogMemoized,
  type PinnedFile,
  Lazy,
} from "aula-engine";
import { cachedAsset } from "aula-voice/node";
import { videoRun } from "@beff/aula";
import { ASSETS, sharedStorage, voiceBag } from "../assets.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of the tests. */
const tested = await nodeEngine();

/** Texts as the script has them: a title, a heading, and paragraphs with
 * clauses, numbers, a question and a long sentence. The last one is longer than one model call
 * (250 tokens), so it is cut at its sentences. */
const TEXTS: string[] = [
  "From Request to Video.",
  "The engine draws each frame on the clock of the narration: 15 frames a second, 1280 by 720.",
  "Why does the move wait? It starts on the first word of its say, and not before.",
  "A bank keeps only a part of its deposits as cash. It lends the rest to borrowers, and those loans become deposits at other banks. Those banks lend again, so the money supply grows. In 2023, a deposit insurance fund covered $250,000 per depositor, per bank. A run starts when many savers ask for their money at the same time.",
];

/** The place of `file` in the asset cache. */
const kept = (file: PinnedFile): string =>
  cachedAsset(ASSETS, getEngine(tested).site.hostedFiles([file], undefined)[0] ?? fault(`no place for ${file.name}`));

/** One short text in Brazilian Portuguese (#1429) and one in Spanish (#1418,
 * with `¿`), for the language cases below. The full pass of word times is the English one: the
 * equality of the CLI and browser clocks is generic machinery, and the forms of each language's
 * rules (numbers, amounts, file names) are pinned as tokens in `portuguese.test.ts` and
 * `spanish.test.ts` of aula-voice, with no model run. */

test("aula-voice gives the same word times in the CLI and in the browser", { timeout: 600_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  const catalog = await getCatalogMemoized(await nodeEngine());
  const { sampleRate } = catalog;
  const defaultFile = (language: "en" | "pt-br" | "es"): PinnedFile => {
    const file = catalogVoice(catalog, catalogLanguage(catalog, language).defaultVoice).files[0];
    if (file == null) throw new Error(`the default voice of ${language} has no weight file`);
    return file;
  };
  const weights = kept(defaultFile("en"));
  await using _lazies = Lazy.scope();
  const cli = voiceNarrator(voiceBag(sharedStorage), "aula/george", "en");
  // The CLI's narrator makes the weight file from the kept raw files; the browser's call reads it.
  await cli.time(["Warm", "up."], { plain: ["Warm", "up."], sentences: [0], sentencePause: 1 });
  const model = aulaVoiceModel(tested, new Uint8Array(readFileSync(weights)));
  const clocks = [];
  for (const text of TEXTS) {
    const words = getEngine(tested).engine.words(text);
    // Each text is paced as one sentence: the pace is the same in the CLI and in the browser.
    const cue = { plain: words, sentences: [0], sentencePause: 1 };
    const a = await cli.time(words, cue);
    // `time` is `speak` without the samples, in the CLI and in the browser.
    const spoken = speakCue(model, sampleRate, "en", words, cue);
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
      language: "pt-br" as const,
      weightFile: defaultFile("pt-br"),
      warm: ["Aquecer", "a", "voz."],
      text: "Por que o backend demora 50 ms para responder?",
    },
    {
      language: "es" as const,
      weightFile: defaultFile("es"),
      warm: ["Calentar", "la", "voz."],
      text: "¿Por qué el backend tarda 50 ms en responder?",
    },
  ]) {
    const localCli = voiceNarrator(voiceBag(sharedStorage), catalogLanguage(catalog, language).defaultVoice, language);
    await localCli.time(warm, { plain: warm, sentences: [0], sentencePause: 1 });
    const localModel = aulaVoiceModel(tested, new Uint8Array(readFileSync(kept(weightFile))));
    const words = getEngine(tested).engine.words(text);
    const cue = { plain: words, sentences: [0], sentencePause: 1 };
    const a = await localCli.time(words, cue);
    const spoken = speakCue(localModel, sampleRate, language, words, cue);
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

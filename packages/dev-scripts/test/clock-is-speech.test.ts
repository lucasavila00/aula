// The clock of a cue is the clock of its speech: for the same words, aula-voice's `time`
// and `speak` give the same number of samples and the same start for each word, exactly. The web
// app draws each chapter on the clocks of its cues before their speech, and plays each cue sound
// at the place that the drawing gives it (packages/aula-project/src/videos.ts). So the web app
// shows the pictures and plays the samples of `aula export` only while this is true.
//
// The test runs the narrator of the CLI (the same engine and phonemizer as the browser:
// same-times.test.ts) on each cue of each project of fixtures/. For each chapter, the narration on
// the clocks (`timeChapter`) must be the narration of the joined speeches (`narratedChapter`). Each
// other language (pt-BR #1429, es #1418) gets one short cue on its own narrator: the full
// pass is English, and what differs is the phonemizer and the model of the language.
// It gets the weight file as the CLI does (assets.ts: the asset cache, downloaded on first use).
// It runs the model. `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import {
  getG2pMemoized,
  Lazy,
  narrationScript,
  words as wordsOf,
  type AssetsCapability,
  type RunStorageCapability,
  memoryStorage,
} from "aula-engine";
import { resolveChapters, recommendedVoice, resolveVideos, videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { narratedChapter, type Speech, timeChapter, type Timing } from "aula-voice";
import { aulaVoice, type FsCapability } from "aula-voice/node";
import { TEST_DOWNLOAD } from "../assets.ts";
import { texts } from "../../aula-video/src/chapters.ts";
import { host, inputsOf, loadEntry } from "aula-project/node";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});
/** The download and the files of the model, as the CLI gives them. */
const options = TEST_DOWNLOAD;

/** The clock of a speech: its length, its rate, its word times, the starts of its sentences and of
 * their sounds, and its spoken words. */
const clockOf = (speech: Speech): Timing => ({
  samples: speech.samples.length,
  sampleRate: speech.sampleRate,
  sentences: speech.sentences,
  sounds: speech.sounds,
  words: speech.words,
  ...(speech.spoken == null ? {} : { spoken: speech.spoken }),
});

test("the clock of each cue of fixtures/ is the clock of its speech", { timeout: 1_200_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  await using lazies = Lazy.scope();
  await using runStorage = memoryStorage();
  const narrator = aulaVoice({ ...capabilities, runStorage }, options, "en");
  // The videos of fixtures/index.ts, drafts too.
  const root = await loadEntry(capabilities, (url) => import(url), ROOT, path.join(ROOT, "fixtures"), [], undefined);
  const found = await Promise.all(
    resolveVideos(root.entry, inputsOf(root, recommendedVoice, undefined)).videos.map((video) =>
      resolveChapters(video),
    ),
  );
  expect(found.length).toBeGreaterThan(5);
  let cues = 0;
  for (const project of found) {
    const script = narrationScript(engine, project, texts(project, host(capabilities, engine, ROOT, [])));
    for (const [index, chapter] of script.entries()) {
      const timings: Timing[] = [];
      const speeches: Speech[] = [];
      for (const cue of chapter) {
        const timing = await narrator.time(cue.words, cue);
        const speech = await narrator.speak(cue.words, cue);
        // Exact: the same number of samples and the same start for each word. `time` may also
        // carry `cue` phonemes for `aula check` notes; that value is not part of the speech clock.
        const { cue: _cuePhonemes, ...clock } = timing;
        expect({ cue: cue.text, clock: clockOf(speech) }).toEqual({ cue: cue.text, clock });
        timings.push(timing);
        speeches.push(speech);
        cues++;
      }
      const place = `${project.id}, chapter ${String(index)}`;
      expect({ place, narration: timeChapter(engine, chapter, timings) }).toEqual({
        place,
        narration: narratedChapter(engine, chapter, speeches).narration,
      });
    }
  }
  console.log(`clock-is-speech: ${String(cues)} cues of ${String(found.length)} projects`);

  // One short cue for each other language (pt-BR #1429, es #1418, with `¿` and `¡`): the
  // narrator's clock of the language is its speech's clock, on the phonemizer and the model of
  // that language. The full pass above is English; the chapter equality and a fresh narrator's
  // samples are generic (same-times.test.ts runs two model instances of English against each
  // other), so they are not repeated per language.
  for (const { language, text } of [
    { language: "pt-BR" as const, text: "Por que o backend demora 50 ms para responder?" },
    {
      language: "es" as const,
      text: "¿Por qué el backend tarda 50 ms en responder? ¡La lluvia cae sobre el cerro!",
    },
  ]) {
    const localNarrator = aulaVoice({ ...capabilities, runStorage }, options, language);
    const words = wordsOf(engine, text);
    const cue = { plain: words, sentences: [0], sentencePause: 1 };
    const timing = await localNarrator.time(words, cue);
    const speech = await localNarrator.speak(words, cue);
    const { cue: _cuePhonemes, ...clock } = timing;
    expect({ cue: text, clock: clockOf(speech) }).toEqual({ cue: text, clock });
    console.log(`clock-is-speech ${language}: 1 cue`);
  }
});

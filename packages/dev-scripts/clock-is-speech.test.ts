// The clock of a cue is the clock of its speech: for the same words, aula-voice's `time`
// and `speak` give the same number of samples and the same start for each word, exactly. The web
// app draws each chapter on the clocks of its cues before their speech, and plays each cue sound
// at the place that the drawing gives it (packages/aula-video/src/videos.ts). So the web app
// shows the pictures and plays the samples of `aula export` only while this is true.
//
// The test runs the narrator of the CLI (the same engine and phonemizer as the browser:
// same-times.test.ts) on each cue of each project of examples/. For each chapter, the narration on
// the clocks (`timeChapter`) must be the narration of the joined speeches (`joinChapter`).
// It reads the weight file from the models folder and never downloads (fetch-assets.ts puts the
// release files there). It runs the model. `pnpm test` runs it with the narration tests, after
// fetch-assets.ts.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { narrationScript } from "@beff/aula-core/text";
import { seriesVideos } from "@beff/aula-core";
import { expect, test } from "vitest";

import { joinChapter, type Speech, timeChapter, type Timing } from "../aula-narration/src/index.ts";
import { aulaVoice, type FsCapability } from "../aula-narration/src/node.ts";
import { ASSETS, noDownload } from "./assets.ts";
import { texts } from "../aula-video/src/chapters.ts";
import { host, loadIndex } from "../aula-video/src/node.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
/** The download and the files of the model, as the CLI gives them. */
const options = {
  fetch: noDownload,
  sleep: () => Promise.resolve(),
  cache: ASSETS,
  downloading: () => undefined,
  downloadTried: () => undefined,
};

/** The clock of a speech: its length, its rate, its word times, the starts of its sentences and its
 * spoken words. */
const clockOf = (speech: Speech): Timing => ({
  samples: speech.samples.length,
  sampleRate: speech.sampleRate,
  sentences: speech.sentences,
  words: speech.words,
  ...(speech.spoken === undefined ? {} : { spoken: speech.spoken }),
});

test("the clock of each cue of examples/ is the clock of its speech", { timeout: 1_200_000 }, async () => {
  const narrator = aulaVoice(capabilities, options);
  // The videos of examples/index.ts, drafts too.
  const root = await loadIndex(capabilities, (url) => import(url), ROOT, path.join(ROOT, "examples"));
  const found = seriesVideos(root).videos.map((video) => video.video);
  expect(found.length).toBeGreaterThan(5);
  let cues = 0;
  for (const project of found) {
    const script = narrationScript(project, texts(project, host(capabilities, ROOT)));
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
      expect({ place, narration: timeChapter(chapter, timings) }).toEqual({
        place,
        narration: joinChapter(chapter, speeches).narration,
      });
    }
  }
  console.log(`clock-is-speech: ${String(cues)} cues of ${String(found.length)} projects`);
});

// The clock of a cue is the clock of its speech: for the same words, aula-voice's `time`
// and `speak` give the same number of samples and the same start for each word, exactly. The web
// app draws each chapter on the clocks of its cues before their speech, and plays each cue sound
// at the place that the drawing gives it (packages/aula-project/src/videos.ts). So the web app
// shows the pictures and plays the samples of `aula export` only while this is true.
//
// The test runs the narrator of the CLI (the same engine and phonemizer as the browser:
// same-times.test.ts) on each cue of each project of examples/. For each chapter, the narration on
// the clocks (`timeChapter`) must be the narration of the joined speeches (`joinChapter`).
// The weight file downloads on first use, and the workflow caches it. Outside CI it skips when it
// is missing. It runs the model. `pnpm test` runs it with the narration tests.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { AULA_VOICE_WEIGHTS, joinChapter, type Speech, timeChapter, type Timing } from "../aula-narration/src/index.ts";
import { aulaVoice, aulaVoiceFolder, type FsCapability } from "../aula-narration/src/node.ts";
import { texts } from "../aula-project/src/chapters.ts";
import { host, loadProject } from "../aula-project/src/node.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const MODELS = path.join(os.homedir(), ".cache/aula/models");

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
/** The download and the files of the model, as the CLI gives them. */
const options = { fetch, models: MODELS, downloading: () => undefined };

const ci = process.env["CI"] !== undefined;
const weights = path.join(aulaVoiceFolder(MODELS), AULA_VOICE_WEIGHTS.path);

/** The subfolders of `folder`, with no `node_modules` and no hidden folder. */
const folders = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith("."))
    .map((entry) => path.join(folder, entry.name));

/** The project folders of examples/: each folder with `index.ts`, one level deep or in a section. */
function projects(): string[] {
  return folders(path.join(ROOT, "examples")).flatMap((folder) =>
    existsSync(path.join(folder, "index.ts"))
      ? [folder]
      : folders(folder).filter((inner) => existsSync(path.join(inner, "index.ts"))),
  );
}

/** The clock of a speech: its length, its rate, its word times and its spoken words. */
const clockOf = (speech: Speech): Timing => ({
  samples: speech.samples.length,
  sampleRate: speech.sampleRate,
  words: speech.words,
  ...(speech.spoken === undefined ? {} : { spoken: speech.spoken }),
});

test.skipIf(!existsSync(weights) && !ci)(
  "the clock of each cue of examples/ is the clock of its speech",
  { timeout: 1_200_000 },
  async () => {
    const narrator = aulaVoice(capabilities, options);
    const found = projects();
    expect(found.length).toBeGreaterThan(5);
    let cues = 0;
    for (const folder of found) {
      const project = await loadProject(capabilities, (url) => import(url), ROOT, folder);
      const script = narrationScript(project, texts(project, host(capabilities, ROOT)));
      for (const [index, chapter] of script.entries()) {
        const timings: Timing[] = [];
        const speeches: Speech[] = [];
        for (const cue of chapter) {
          const timing = await narrator.time(cue.words);
          const speech = await narrator.speak(cue.words);
          // Exact: the same number of samples and the same start for each word. `time` may also
          // carry `cue` phonemes for `aula check` notes; that value is not part of the speech clock.
          const { cue: _cuePhonemes, ...clock } = timing;
          expect({ cue: cue.text, clock: clockOf(speech) }).toEqual({ cue: cue.text, clock });
          timings.push(timing);
          speeches.push(speech);
          cues++;
        }
        const place = `${path.relative(ROOT, folder)}, chapter ${String(index)}`;
        expect({ place, narration: timeChapter(chapter, timings) }).toEqual({
          place,
          narration: joinChapter(chapter, speeches).narration,
        });
      }
    }
    console.log(`clock-is-speech: ${String(cues)} cues of ${String(found.length)} projects`);
  },
);

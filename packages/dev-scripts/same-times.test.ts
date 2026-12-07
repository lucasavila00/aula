// aula-voice gives the same word times in the CLI and in the browser, so the clock that `aula
// preview` draws on is the clock that plays. This test runs both on the same texts:
// - the CLI's narrator (`aulaVoice` of node.ts: the weight file from aula-voice's release)
//   and the browser's parts (the same engine, aula-tts, and the same phonemizer, misaki). The word
//   times and the length must be equal, `time` must be `speak` without the samples, and the word
//   times are kept as a snapshot. The times come from the model's own durations (`alignWords`).
// The weight file downloads on first use, and the workflow caches it. Outside CI it skips when it
// is missing. It runs the model. `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import {
  AULA_VOICE_WEIGHTS,
  britishPhonemizer,
  KOKORO_VOCAB,
  speakAulaVoice,
  timeAulaVoice,
} from "../aula-narration/src/index.ts";
import { words as wordsOf } from "../aula-core/src/text.ts";
import { aulaVoiceModel } from "../aula-narration/src/aula-voice-tts.ts";
import { aulaVoice, aulaVoiceFolder, type FsCapability } from "../aula-narration/src/node.ts";

const MODELS = path.join(os.homedir(), ".cache/aula/models");

/** Texts as the script has them: a title, a heading, and paragraphs with
 * clauses, numbers, a question and a long sentence. The last one is longer than one model call
 * (250 tokens), so it is cut at its sentences. */
const TEXTS: string[] = [
  "From Request to Video.",
  "Words set the clock.",
  "A bank lends the deposits of savers to borrowers, plus interest.",
  "The engine draws each frame on the clock of the narration: 15 frames a second, 1280 by 720.",
  "Why does the move wait? It starts on the first word of its say, and not before.",
  "Each chapter is a list of rows; each row is one call, and its text is a tagged template, which no formatter wraps, so a search for say prints the script of the whole video, line by line, with the place of each line in its file.",
  "A bank keeps only a part of its deposits as cash. It lends the rest to borrowers, and those loans become deposits at other banks. Those banks lend again, so the money supply grows. In 2023, a deposit insurance fund covered $250,000 per depositor, per bank. A run starts when many savers ask for their money at the same time.",
];

const capabilities = Capabilities.create<FsCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
});
/** The download and the files of the model, as the CLI gives them. */
const options = { fetch, models: MODELS, downloading: () => undefined };

const ci = process.env["CI"] !== undefined;
const weights = path.join(aulaVoiceFolder(MODELS), AULA_VOICE_WEIGHTS.path);

test.skipIf(!existsSync(weights) && !ci)(
  "aula-voice gives the same word times in the CLI and in the browser",
  { timeout: 600_000 },
  async () => {
    const cli = aulaVoice(capabilities, options);
    // The CLI's narrator downloads the file; the browser's parts read it.
    await cli.time(["Warm", "up."]);
    const parts = {
      model: await aulaVoiceModel(new Uint8Array(readFileSync(weights))),
      phonemize: britishPhonemizer(new Set(KOKORO_VOCAB.keys())),
    };
    const clocks = [];
    for (const text of TEXTS) {
      const words = wordsOf(text);
      const [a, b] = [await cli.time(words), await timeAulaVoice(parts, words)];
      expect({ text, clock: b }).toEqual({ text, clock: a });
      // `time` is `speak` without the samples. `cue` on the clock is only for `aula check` notes.
      const spoken = await speakAulaVoice(parts, words);
      expect({
        samples: spoken.samples.length,
        sampleRate: spoken.sampleRate,
        words: spoken.words,
        spoken: spoken.spoken,
      }).toEqual({ samples: a.samples, sampleRate: a.sampleRate, words: a.words, spoken: a.spoken });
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
  },
);

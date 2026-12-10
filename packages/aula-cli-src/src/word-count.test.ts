// `aula check` and `aula timeline` read one count of spoken words: the count of the narrator
// (`Timing.spoken`), with "Node.js", "1,024" and "GPU" as the narrator says them.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { initG2p, loadEngine } from "@beff/aula-core/run";
import { Capabilities } from "@beff/diy";
import {
  type AulaVoiceModel,
  britishPhonemizer,
  KOKORO_VOCAB,
  processRunStorage,
  runStorageCapabilities,
  tryTimeAulaVoice,
} from "@beff/aula-narration";
import { beforeAll, expect, test } from "vitest";

import type { ClockCapability, FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { check, timeline } from "./commands.ts";
import project from "./fixtures/word-count/index.ts";
import { oneNarrator } from "@beff/aula-narration";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A fake model: each token lasts one frame. The words and their count come from the real G2P. */
const model: AulaVoiceModel = {
  speak: (ids) => ({ audio: new Float32Array(ids.length * 300).fill(0.25), durations: ids.map(() => 1) }),
};
const parts = { model, phonemize: britishPhonemizer(new Set(KOKORO_VOCAB.keys())) };
const storage = runStorageCapabilities(processRunStorage);

beforeAll(async () => {
  await loadEngine();
  await initG2p();
});

/** The narrator's count of the spoken words of `words` (`Timing.spoken`). */
async function spoken(words: readonly string[]): Promise<number> {
  const timed = await tryTimeAulaVoice(storage, parts, words, { sentences: [0], sentencePause: 0 });
  if (timed._tag === "Left" || timed.right.spoken === undefined) throw new Error("no count");
  return timed.right.spoken;
}

/** The capabilities of the CLI with the narrator of the real G2P and the fake model. */
function capabilities(
  out: string[],
): Capabilities<ClockCapability | FsCapability | LogCapability | NarratorCapability> {
  return Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: { out: (line) => void out.push(line), write: (text) => void out.push(text), err: () => undefined },
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check and timeline do not speak")),
      time: async (words, text) => {
        const timed = await tryTimeAulaVoice(storage, parts, words, text);
        if (timed._tag === "Left") throw new Error("no spoken sound");
        return timed.right;
      },
      tryTime: (runStorage, words, text) => tryTimeAulaVoice(runStorage, parts, words, text),
    }),
  });
}

test("check and timeline give the narrator's count of the spoken words", async () => {
  // The cues of the chapter: its heading and its paragraph, as the engine splits them.
  const heading = ["Spoken", "words."];
  const paragraph = Array.from({ length: 5 }, () => ["Node.js", "reads", "1,024", "GPU", "rows."]).flat();
  const paragraphWords = await spoken(paragraph);
  const chapterWords = (await spoken(heading)) + paragraphWords;
  // The narrator's count is not the written count: 25 written words are 50 spoken words.
  expect(paragraphWords).toBe(50);

  // `aula check --json`: the long-paragraph and the fast-chapter warnings give the narrator's count.
  const checked: string[] = [];
  await check(capabilities(checked), ROOT, project, [], true);
  expect(JSON.parse(checked.join(""))).toMatchObject({
    findings: expect.arrayContaining([
      expect.objectContaining({
        code: "long-paragraph",
        message: expect.stringContaining(`speaks ${String(paragraphWords)} words`),
      }),
      expect.objectContaining({
        code: "fast-chapter",
        message: expect.stringContaining(`(${String(chapterWords)} words in`),
      }),
    ]),
  });

  // `aula timeline --json`: the pace report gives the same count.
  const timed: string[] = [];
  await timeline(capabilities(timed), ROOT, project, [], true);
  expect(JSON.parse(timed.join(""))).toMatchObject({
    video: { words: chapterWords, longestParagraph: { words: paragraphWords } },
  });
});

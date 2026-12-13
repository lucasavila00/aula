// `aula check` and `aula timeline` read one count of spoken words: the count of the narrator
// (`Timing.spoken`), with "Node.js", "1,024" and "GPU" as the narrator says them.
import { fileURLToPath } from "node:url";

import { initG2p, loadEngine } from "@beff/aula-core/run";
import { Capabilities } from "@beff/diy";
import { predictAulaVoice, speakAulaVoice, speechNarrator } from "@beff/aula-narration";
import { beforeAll, expect, test } from "vitest";

import type { ClockCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import type { FsCapability } from "@beff/aula-video/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, fakeParts, fakeStorage, testFs } from "./fixtures/capabilities.ts";
import { check, timeline } from "./commands.ts";
import project from "./fixtures/word-count/index.ts";
import { oneNarrator } from "@beff/aula-narration";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const parts = fakeParts();
const storage = fakeStorage;
const fakeNarrator = speechNarrator(
  (words, text) => speakAulaVoice(parts, words, text),
  (runStorage, words, text) => predictAulaVoice(runStorage, parts, words, text),
);

beforeAll(async () => {
  await loadEngine();
  await initG2p();
});

/** The narrator's count of the spoken words of `words` (`Timing.spoken`). */
async function spoken(words: readonly string[]): Promise<number> {
  const timed = await fakeNarrator.tryTime(storage, words, { plain: words, sentences: [0], sentencePause: 0 });
  if (timed._tag === "Left" || timed.right.spoken == null) throw new Error("no count");
  return timed.right.spoken;
}

/** The capabilities of the CLI with the narrator of the real G2P and the fake model. */
function capabilities(
  out: string[],
): Capabilities<ClockCapability | FsCapability | LogCapability | NarratorCapability> {
  return Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out, null),
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check and timeline do not speak")),
      time: async (words, text) => {
        const timed = await fakeNarrator.tryTime(storage, words, text);
        if (timed._tag === "Left") throw new Error("no spoken sound");
        return timed.right;
      },
      tryTime: (runStorage, words, text) => fakeNarrator.tryTime(runStorage, words, text),
      predict: (runStorage, words, text) => predictAulaVoice(runStorage, parts, words, text),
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

  // `aula check --json`: the facts of the clock that the rules read (long-paragraph and
  // fast-chapter of @beff/aula-method) give the narrator's count.
  const checked: string[] = [];
  await check(capabilities(checked), ROOT, resolvedVideo(project), [], true);
  expect(JSON.parse(checked.join(""))).toMatchObject({
    findings: expect.arrayContaining([
      expect.objectContaining({
        code: "test-clock",
        message: expect.stringContaining(`${String(paragraphWords)} words in`),
      }),
      expect.objectContaining({
        code: "test-clock",
        message: `the chapter speaks ${String(chapterWords)} words`,
      }),
    ]),
  });

  // `aula timeline --json`: the pace report gives the same count.
  const timed: string[] = [];
  await timeline(capabilities(timed), ROOT, resolvedVideo(project), [], true);
  expect(JSON.parse(timed.join(""))).toMatchObject({
    video: { words: chapterWords, longestParagraph: { words: paragraphWords } },
  });
});

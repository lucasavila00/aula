// `aula check` and `aula timeline` read one count of spoken words: the count of the narrator
// (`Timing.spoken`), not the count of the written words.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { fileURLToPath } from "node:url";

import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { Capabilities } from "@beff/diy";
import { oneNarrator } from "aula-voice";
import { beforeAll, expect, test } from "vitest";

import type { NarratorCapability } from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, fakeNarrator, testFs } from "./fixtures/capabilities.ts";
import { check, timeline } from "../src/commands.ts";
import project from "./fixtures/word-count/index.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const narrator = fakeNarrator(300);

beforeAll(async () => {});

/** The narrator's count of the spoken words of `words` (`Timing.spoken`). */
async function spoken(words: readonly string[]): Promise<number> {
  const timed = await narrator.tryTime(words, { plain: words, sentences: [0], sentencePause: 0 });
  if (timed._tag === "Left" || timed.right.spoken == null) throw new Error("no count");
  return timed.right.spoken;
}

/** The capabilities of the CLI with the fake narrator. */
function capabilities(
  out: string[],
): Capabilities<
  | AssetsCapability
  | ClockCapability
  | FsCapability
  | RunStorageCapability
  | LogCapability
  | NarratorCapability
  | TexCapability
> {
  return Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out, null),
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check and timeline do not speak")),
      time: (words, text) => narrator.time(words, text),
      tryTime: (words, text) => narrator.tryTime(words, text),
      predict: (words, text) => narrator.predict(words, text),
    }),
  });
}

test("check and timeline give the narrator's count of the spoken words", async () => {
  await using run = await videoRun(await nodeEngine());
  // The cues of the chapter: its heading and its paragraph, as the engine splits them.
  const heading = ["Spoken", "words."];
  const paragraph = Array.from({ length: 5 }, () => ["Node.js", "reads", "1,024", "GPU", "rows."]).flat();
  const paragraphWords = await spoken(paragraph);
  const chapterWords = (await spoken(heading)) + paragraphWords;
  // The narrator's count is not the written count: the fake says "Node.js" and "1,024" as two
  // words each, so 25 written words are 35 spoken words.
  expect(paragraphWords).toBe(35);

  // `aula check --json`: the facts of the clock that the rules read (long-paragraph and
  // fast-chapter of @beff/aula-method) give the narrator's count.
  const checked: string[] = [];
  await check(capabilities(checked), ROOT, ROOT, await resolvedVideo(project), [], true, []);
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
  await timeline(capabilities(timed), ROOT, ROOT, await resolvedVideo(project), [], true);
  expect(JSON.parse(timed.join(""))).toMatchObject({
    video: { words: chapterWords, longestParagraph: { words: paragraphWords } },
  });
});

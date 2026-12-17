// A paragraph that is longer than the narrator reads at one time (#944): each command stops with
// an error at the line of the paragraph, before the narrator gets the text. `aula export` stops at
// the same check as `aula check` (exportCheck).
import { fileURLToPath } from "node:url";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, readChapter, say, videoRun } from "@beff/aula";
import { initG2p, type EngineCapability, type TexCapability } from "aula-engine";
import { Capabilities } from "@beff/diy";
import { beforeAll, expect, test } from "vitest";

import type { ClockCapability, LogCapability, NarratorCapability } from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { check, timeline } from "../src/commands.ts";
import long from "./fixtures/long-paragraph/index.ts";
import { theme } from "./fixtures/errors/theme.ts";
import { oneNarrator } from "aula-voice";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await nodeEngine().getEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FILE = "packages/aula-cli/test/fixtures/long-paragraph/long.ts";
const MESSAGE =
  'this paragraph is too long to narrate: "It starts here, word word word word word…" has 4 203 words and 4 204 tokens (words and marks); the narrator reads at most 4 096 tokens at one time';

beforeAll(async () => {
  await initG2p(engine);
});

/** The narrator of these tests fails: no command may give it the text. */
const never = () => Promise.reject(new Error("the narrator got a text"));

/** Capabilities whose narrator fails, with the output in `out`. */
function capabilities(out: string[]) {
  return Capabilities.create<
    EngineCapability | ClockCapability | FsCapability | LogCapability | NarratorCapability | TexCapability
  >({
    getEngine: nodeEngine().getEngine,
    tex: nodeEngine().tex,
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out, out),
    narrator: oneNarrator({ speak: never, time: never, tryTime: never, predict: never }),
  });
}

/** The error of the long paragraph, at its line, with its longest say. */
const LIMIT = {
  code: "limit-narration-text",
  message: MESSAGE,
  hint: "split this paragraph into shorter ones: each paragraph is one narration cue",
  location: { file: expect.stringContaining("long.ts") as unknown, line: 16 },
  related: [{ label: "its longest say", location: { line: 18 } }],
};

test("check: the long paragraph is an error at its line", async () => {
  await using run = await videoRun(nodeEngine());
  const out: string[] = [];
  expect(await check(capabilities(out), ROOT, ROOT, await resolvedVideo(long), [], true, [])).toBe(false);
  // The one error of the paragraph: not also "no spoken words".
  expect(JSON.parse(out.join(""))).toMatchObject({ errors: 1, findings: [LIMIT] });
  const text: string[] = [];
  expect(await check(capabilities(text), ROOT, ROOT, await resolvedVideo(long), [], false, [])).toBe(false);
  expect(text.join("\n")).toContain(MESSAGE);
  expect(text.join("\n")).toContain(`${FILE}:16`);
});

test("timeline: the long paragraph is its one error", async () => {
  await using run = await videoRun(nodeEngine());
  const out: string[] = [];
  expect(await timeline(capabilities(out), ROOT, ROOT, await resolvedVideo(long), [], true)).toBe(false);
  const model: unknown = JSON.parse(out.join(""));
  expect(model).toMatchObject({ errors: 1 });
  expect(out.join("")).toContain('"code": "limit-narration-text"');
  const text: string[] = [];
  expect(await timeline(capabilities(text), ROOT, ROOT, await resolvedVideo(long), [], false)).toBe(false);
  expect(text.join("")).toContain(`error[limit-narration-text]: ${MESSAGE}`);
});

/** The codes of the read of a one-paragraph chapter whose say has `count` words. */
async function codesOfSay(count: number): Promise<(string | undefined | null)[]> {
  const words = Array.from({ length: count }, () => "word").join(" ");
  const text = Object.assign([words], { raw: [words] }) as TemplateStringsArray;
  const chapter = AulaChapter({
    id: "edge",
    heading: say`Edge`,
    metaphor: "a page",
    camera: "off",
    timeline: () => [paragraph({}, {}), say(text)],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "edge",
      music: false,
      title: say`Edge`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  return readChapter(project, 1, {}).diagnostics.map((d) => d.code);
}

test("a paragraph of 4 096 tokens is read; one more token is the error", async () => {
  await using run = await videoRun(nodeEngine());
  expect(await codesOfSay(4096)).not.toContain("limit-narration-text");
  expect(await codesOfSay(4097)).toEqual(["limit-narration-text"]);
});

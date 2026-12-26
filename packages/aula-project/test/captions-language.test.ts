// The captions of a pt-BR or es video break at the grammatical boundaries of its language: the timeline
// of fixtures/language-pt-br and fixtures/language-es, with a fake narrator and no hosted file.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type HighlightCapability,
  getEngine,
  type RunStorageCapability,
  type TexCapability,
  type Sentence,
  type SentenceSpeech,
  videoText,
} from "aula-engine";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/program";
import { loadFixture } from "./bundled-repository.ts";
import { renderChapter, videoRun } from "@beff/aula";
import { texts } from "aula-video";
import { narrateScript } from "aula-voice";
import { narrationScript, pageEngine } from "aula-engine/test";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const tested = await pageEngine();
/** The root bag of the tests. */
const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | HighlightCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
});
const RATE = 24_000;

/** The fake narrator: 0.3 s of a constant for each word. */
const speak = ({ words }: Sentence): SentenceSpeech => {
  const each = Math.round(0.3 * RATE);
  return {
    samples: new Float32Array(each * words.length).fill(0.1),
    words: Uint32Array.from({ length: words.length }, (_, i) => i * each),
  };
};

/** The lines of each caption block of chapter 1 of the fixture `folder`. */
async function chapterLines(folder: string): Promise<string[][]> {
  const { project, host } = await loadFixture(capabilities, path.join(ROOT, folder));
  const narrated = await narrateScript(
    capabilities,
    (sentence) => Promise.resolve(speak(sentence)),
    await narrationScript(project.language, videoText(project, texts(project, host), host)),
    () => undefined,
  );
  const drawn = narrated.map(({ narration }, index) => {
    const { value } = renderChapter(project, index, { host, narration });
    if (value == null) throw new Error(`chapter ${String(index)} did not draw`);
    return { tag: "drawn" as const, val: value.timeline };
  });
  const video = getEngine(capabilities).engine.videoTimeline(drawn, 60, project.language);
  return (video.chapters[1]?.captions ?? []).map((block) => block.lines);
}

// Before the verb `guarda`, and before the link `e` or `con`: by length alone, each would break
// after the first place where both lines fit.
test("the captions of a pt-BR video break at the grammatical boundaries", { timeout: 10_000 }, async () => {
  await using _run = await videoRun(capabilities);
  const lines = await chapterLines("fixtures/language-pt-br");
  expect(lines).toContainEqual(["Em 2024, o coração da manhã", "guarda cada arquivo com carinho."]);
  expect(lines).toContainEqual(["O filho caminha pela terra", "e sonha com o ferro do carro."]);
});

test("the captions of an es video break at the grammatical boundaries", { timeout: 10_000 }, async () => {
  await using _run = await videoRun(capabilities);
  const lines = await chapterLines("fixtures/language-es");
  expect(lines).toContainEqual(["En 2024, el corazón de la mañana", "guarda cada archivo con cariño."]);
  expect(lines).toContainEqual(["La narración lee cada palabra", "con la voz de su idioma."]);
});

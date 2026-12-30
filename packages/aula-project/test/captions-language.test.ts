// The captions of a pt-BR or es video break at the grammatical boundaries of its language: the timeline
// of fixtures/language-pt-br and fixtures/language-es, with a fake narrator and no hosted file.

import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type HighlightCapability,
  getEngine,
  type RunStorageCapability,
  type TexCapability,
  videoText,
} from "aula-engine";
import { expect, test } from "vitest";

import { loadFixture } from "./loaded-fixture.ts";
import { renderChapter, videoRun } from "@beff/aula";
import { texts } from "./texts.ts";
import {
  cueSpeech,
  narratedChapters,
  narrationScript,
  pageEngine,
  type Sentence,
  type SentenceSpeech,
} from "aula-engine/test";

const tested = await pageEngine();
/** The root bag of the tests. */
const capabilities = Capabilities.create<AssetsCapability | HighlightCapability | RunStorageCapability | TexCapability>(
  {
    ...tested,
  },
);
const RATE = 48_000;

/** The fake narrator: 0.3 s of a constant for each word. */
const speak = ({ words }: Sentence): SentenceSpeech => {
  const each = Math.round(0.3 * RATE);
  return {
    samples: new Float32Array(each * words.length).fill(0.1),
    words: Uint32Array.from({ length: words.length }, (_, i) => i * each),
  };
};

/** The lines of each caption block of chapter 1 of the project of `json`, the URL of its `aula.json`. */
async function chapterLines(json: string): Promise<string[][]> {
  const { video: resolved, host } = await loadFixture(capabilities, path.dirname(fileURLToPath(json)));
  const script = narrationScript(resolved.language, videoText(resolved, texts(resolved, host), host));
  const speeches = await Promise.all(
    script.map((cues) => Promise.all(cues.map((cue) => cueSpeech(cue, (one) => Promise.resolve(speak(one)))))),
  );
  const chapters = script.map((cues, index) => ({ cues, speeches: speeches[index] ?? [] }));
  const drawn = narratedChapters(chapters).map(({ narration }, index) => {
    const { value } = renderChapter(resolved, index, { host, narration });
    if (value == null) throw new Error(`chapter ${String(index)} did not draw`);
    return { tag: "drawn" as const, val: value.timeline };
  });
  const video = getEngine(capabilities).engine.videoTimeline(drawn, 60, resolved.language);
  return (video.chapters[1]?.captions ?? []).map((block) => block.lines);
}

// Before the verb `guarda`, and before the link `e` or `con`: by length alone, each would break
// after the first place where both lines fit.
test("the captions of a pt-BR video break at the grammatical boundaries", { timeout: 10_000 }, async () => {
  await using _run = await videoRun(capabilities);
  const lines = await chapterLines(import.meta.resolve("fixture-videos/language-pt-br/aula.json"));
  expect(lines).toContainEqual(["Em 2024, o coração da manhã", "guarda cada arquivo com carinho."]);
  expect(lines).toContainEqual(["O filho caminha pela terra", "e sonha com o ferro do carro."]);
});

test("the captions of an es video break at the grammatical boundaries", { timeout: 10_000 }, async () => {
  await using _run = await videoRun(capabilities);
  const lines = await chapterLines(import.meta.resolve("fixture-videos/language-es/aula.json"));
  expect(lines).toContainEqual(["En 2024, el corazón de la mañana", "guarda cada archivo con cariño."]);
  expect(lines).toContainEqual(["La narración lee cada palabra", "con la voz de su idioma."]);
});

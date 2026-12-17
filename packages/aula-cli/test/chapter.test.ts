import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { readChapter, renderChapter, videoRun } from "@beff/aula";
import {
  type ChapterText,
  getG2pMemoized,
  type Narration,
  readScene,
  getSamplerMemoized,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import { testFs } from "./fixtures/capabilities.ts";
import { host, loadEntry } from "../src/video.ts";
import { videoOf } from "./root-video.ts";
import { nodeEngine } from "@beff/aula/node";
import { userCode } from "./user-code.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const RATE = 24_000;
const WORD = RATE / 4;

/** A fake narrator: the chapter's heading, then one cue per paragraph, a quarter second a word. */
function narrate(text: ChapterText): Narration {
  let frame = 0;
  const cue = (said: string) => {
    let char = 0;
    const words = said.split(" ").map((word) => {
      const w = { text: word, char, startFrame: frame };
      char += word.length + 1;
      frame += WORD;
      return w;
    });
    const start = words[0]?.startFrame ?? frame;
    return { text: said, startFrame: start, speechStartFrame: start, endFrame: frame, words, sentences: [] };
  };
  const cues = [text.heading, ...text.paragraphs.map((p) => p.says.map((s) => s.text).join(" "))].map(cue);
  return { sampleRate: RATE, endFrame: frame, cues };
}

// The two-columns example chapter runs in Node on the WebAssembly engine, as `aula web` builds it.
test("the two-columns chapter compiles to a scene against a fake narration", async () => {
  await using run = await videoRun(await nodeEngine());
  const capabilities = Capabilities.extend(
    Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
      ...tested,
      fs: testFs,
    }),
    userCode(),
  );
  const project = await videoOf(await loadEntry(capabilities, ROOT, path.join(ROOT, "fixtures")), "two-columns");
  const h = host(capabilities, engine, ROOT);

  const text = readChapter(project, 1, { host: h });
  expect(text.diagnostics).toEqual([]);
  if (text.value == null) throw new Error("no text");
  expect(text.value.heading).toBe("A bank in two columns");
  expect(text.value.paragraphs.map((p) => p.says.length)).toEqual([2, 2]);

  const meta = narrate(text.value);
  // The fake narrator starts the first paragraph right after the heading, before the chapter
  // card ends, so the narration waits for the card before the first word.
  // The fake narrator gives no count of its spoken words, so there is no density warning.
  // The root's theme (the method) times the fake narration too: it may warn, never fail.
  const linted = renderChapter(project, 1, { host: h, narration: meta, lint: true });
  expect(linted.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  expect(linted.value?.timeline.samples).toBeGreaterThan(meta.endFrame);
  const first = linted.value?.timeline.narration.cues[1]?.speechStartFrame ?? 0;
  expect(first).toBeGreaterThan(meta.cues[1]?.speechStartFrame ?? 0);

  const built = renderChapter(project, 1, { host: h, narration: meta });
  expect(built.ok).toBe(true);
  const frames = built.value?.timeline.frames ?? 0;
  // The video covers the fake narration: 22 words at a quarter second.
  expect(frames).toBeGreaterThanOrEqual(Math.ceil(5.5 * 60));

  using scene = (await getSamplerMemoized(tested)).load(built.value?.scene ?? new Uint8Array());
  expect(scene.info).toMatchObject({ frames, width: 854, height: 480 });
  expect(readScene(engine, built.value?.scene ?? new Uint8Array()).layers.length).toBeGreaterThan(0);
});

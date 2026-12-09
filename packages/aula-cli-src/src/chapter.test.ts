import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { readChapter, renderChapter } from "@beff/aula-core";
import { sceneInfo, sceneLayers } from "@beff/aula-core/sampler";
import type { ChapterText, Narration } from "@beff/aula-core/text";
import type { FsCapability } from "./capabilities.ts";
import { host, loadProject } from "./project.ts";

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
  const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
  const project = await loadProject(capabilities, ROOT, path.join(ROOT, "examples/two-columns"));
  const h = host(capabilities, ROOT);

  const text = readChapter(project, 1, { host: h });
  expect(text.diagnostics).toEqual([]);
  if (text.value === undefined) throw new Error("no text");
  expect(text.value.heading).toBe("A bank in two columns");
  expect(text.value.paragraphs.map((p) => p.says.length)).toEqual([2, 2]);

  const meta = narrate(text.value);
  // The fake narrator starts the first paragraph right after the heading, before the chapter
  // card ends, so the narration waits for the card before the first word.
  // The fake narrator gives no count of its spoken words, so there is no density warning.
  const linted = renderChapter(project, 1, { host: h, narration: meta, lint: true });
  expect(linted.diagnostics).toEqual([]);
  expect(linted.value?.waits.length).toBe(1);
  const first = linted.value?.narration.cues[1]?.speechStartFrame ?? 0;
  expect(first).toBeGreaterThan(meta.cues[1]?.speechStartFrame ?? 0);

  const built = renderChapter(project, 1, { host: h, narration: meta });
  expect(built.ok).toBe(true);
  const frames = built.value?.frames ?? 0;
  // The video covers the fake narration: 22 words at a quarter second.
  expect(frames).toBeGreaterThanOrEqual(Math.ceil(5.5 * 60));

  const scene = sceneInfo(built.value?.scene ?? new Uint8Array());
  expect(scene).toMatchObject({ frames, width: 854, height: 480 });
  expect(sceneLayers(built.value?.scene ?? new Uint8Array()).length).toBeGreaterThan(0);
});

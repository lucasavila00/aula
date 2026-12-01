import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { readChapter, renderChapter } from "@beff/aula";
import type { ChapterText, Narration } from "@beff/aula/text";
import type { FsCapability } from "./capabilities.ts";
import { host, loadProject } from "./project.ts";
import { chapterMeta, chapterNames } from "@beff/aula/run";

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
    return { text: said, startFrame: start, speechStartFrame: start, endFrame: frame, words };
  };
  const cues = [text.heading, ...text.paragraphs.map((p) => p.says.map((s) => s.text).join(" "))].map(cue);
  return {
    sampleRate: RATE,
    durationSeconds: frame / RATE,
    cues,
    chapters: [{ firstCue: 0, startFrame: 0, endFrame: frame }],
  };
}

// The two-columns example chapter runs in Node on the WebAssembly engine, as `aula web` builds it.
test("the two-columns chapter compiles to Lottie against a fake narration", async () => {
  const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync } });
  const project = await loadProject(capabilities, ROOT, path.join(ROOT, "examples/two-columns"));
  const h = host(capabilities, ROOT);

  const text = readChapter(project, 1, { host: h });
  expect(text.diagnostics).toEqual([]);
  if (text.value === undefined) throw new Error("no text");
  expect(text.value.heading).toBe("A bank in two columns");
  expect(text.value.paragraphs.map((p) => p.says.length)).toEqual([2, 2]);

  const meta = chapterMeta(narrate(text.value), 1, chapterNames(project).length);
  // The fake narrator starts the first paragraph right after the heading, before the heading
  // animation ends, so lint finds the first play late. (Vitest transforms the chapter module:
  // runner.test.ts checks the lines under plain Node.)
  const linted = renderChapter(project, 1, { host: h, narration: meta, lint: true });
  expect(linted.diagnostics).toMatchInlineSnapshot(`
    [
      {
        "hint": "shorten the plays before this say, or split the say at the word where its move starts",
        "location": {
          "col": 29,
          "file": "examples/two-columns/a-bank-in-two-columns.ts",
          "line": 21,
        },
        "message": "the move of this say starts 1.0s after its first word",
        "related": [
          {
            "label": "late play",
            "location": {
              "col": 7,
              "file": "examples/two-columns/a-bank-in-two-columns.ts",
              "line": 24,
            },
          },
        ],
        "severity": "warning",
        "source": undefined,
        "stack": [],
      },
    ]
  `);

  const built = renderChapter(project, 1, { host: h, narration: meta });
  expect(built.ok).toBe(true);
  const frames = built.value?.frames ?? 0;
  // The video covers the fake narration: 22 words at a quarter second.
  expect(frames).toBeGreaterThanOrEqual(Math.ceil(5.5 * 15));

  const lottie: unknown = JSON.parse(built.value?.lottie ?? "null");
  expect(lottie).toMatchObject({ fr: 15, ip: 0, op: frames, w: expect.any(Number), h: expect.any(Number) });
  expect(lottie).toHaveProperty("layers.0");
});

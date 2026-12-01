import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { ChapterText, Narration } from "@beff/aula/text";
import type { FsCapability } from "./capabilities.ts";
import { findWorkspace, pickProject, projectModules } from "./project.ts";
import { buildChapter, loadProjects, chapterText } from "./runner.ts";
import { chapterMeta } from "@beff/aula/run";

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
  // The examples are a workspace of their own.
  const runner = findWorkspace(capabilities, path.join(ROOT, "examples"));
  const modules = await projectModules(capabilities, runner);
  const project = pickProject(await loadProjects(runner, modules), "two-columns");

  const text = await chapterText(capabilities, runner, project, 1);
  expect(text.diagnostics).toEqual([]);
  if (text.text === undefined) throw new Error("no text");
  expect(text.text.heading).toBe("A bank in two columns");
  expect(text.text.paragraphs.map((p) => p.says.length)).toEqual([2, 2]);

  const meta = chapterMeta(narrate(text.text), 1, project.names.length);
  // The fake narrator starts the first paragraph right after the heading, before the heading
  // animation ends, so lint finds the first play late. (Vitest transforms the chapter module:
  // runner.test.ts checks the lines under plain Node.)
  const linted = await buildChapter(capabilities, runner, project, 1, meta, { fps: 15, lint: true, lottiePath: null });
  expect(linted.diagnostics).toMatchInlineSnapshot(`
    [
      {
        "hint": "shorten the plays before this say, or split the say at the word where its move starts",
        "location": {
          "col": 29,
          "file": "projects/two-columns/a-bank-in-two-columns.ts",
          "line": 21,
        },
        "message": "the move of this say starts 1.0s after its first word",
        "related": [
          {
            "label": "late play",
            "location": {
              "col": 7,
              "file": "projects/two-columns/a-bank-in-two-columns.ts",
              "line": 24,
            },
          },
        ],
        "severity": "warning",
        "source": "      say\`A bank owns loans. On the other side,\`,",
        "stack": [],
      },
    ]
  `);

  const lottiePath = path.join(await fs.mkdtemp(path.join(os.tmpdir(), "aula-chapter-")), "chapter.json");
  const built = await buildChapter(capabilities, runner, project, 1, meta, { fps: 15, lint: false, lottiePath });
  expect(built.ok).toBe(true);
  // The video covers the fake narration: 22 words at a quarter second.
  expect(built.frames).toBeGreaterThanOrEqual(Math.ceil(5.5 * 15));

  const lottie: unknown = JSON.parse(await fs.readFile(lottiePath, "utf8"));
  expect(lottie).toMatchObject({ fr: 15, ip: 0, op: built.frames, w: expect.any(Number), h: expect.any(Number) });
  expect(lottie).toHaveProperty("layers.0");
});

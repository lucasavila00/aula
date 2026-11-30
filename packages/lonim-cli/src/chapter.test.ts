import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { ChapterText } from "@beff/lonim/text";
import type { FsCapability } from "./capabilities.ts";
import { Parsers, type ChapterMeta } from "./parsers.ts";
import { findWorkspace, pickProject } from "./project.ts";
import { buildChapter, loadProjects, chapterText } from "./runner.ts";
import { chapterMeta } from "@beff/lonim/run";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const RATE = 24_000;
const WORD = RATE / 4;

/** A fake narrator: the chapter's heading, then one cue per paragraph, a quarter second a word. */
function narrate(text: ChapterText): ChapterMeta {
  let frame = 0;
  const cue = (said: string) => {
    let char = 0;
    const words = said.split(" ").map((word) => {
      const w = { text: word, char, start_frame: frame };
      char += word.length + 1;
      frame += WORD;
      return w;
    });
    return { text: said, start_frame: words[0]?.start_frame ?? frame, end_frame: frame, words };
  };
  const cues = [text.heading, ...text.paragraphs.map((p) => p.says.map((s) => s.text).join(" "))].map(cue);
  return { sample_rate: RATE, cues, chapters: [{ first_cue: 0, start_frame: 0, end_frame: frame }] };
}

// The two-columns example chapter runs in Node on the WebAssembly engine, as `lonim web` builds it.
test("the two-columns chapter compiles to Lottie against a fake narration", async () => {
  const capabilities = Capabilities.create<FsCapability>({ fs });
  const workspace = await findWorkspace(capabilities, ROOT);
  // The workspace's theme module, found as cli.ts finds it: the CLI imports no userspace package.
  const themeFile = createRequire(path.join(ROOT, "package.json")).resolve(workspace.theme);
  const { theme } = Parsers.ThemeModule.parse(await import(pathToFileURL(themeFile).href));
  const runner = { ...workspace, theme };
  const project = pickProject(await loadProjects(capabilities, runner), "two-columns");

  const text = await chapterText(capabilities, runner, project, 1);
  expect(text.diagnostics).toEqual([]);
  if (text.text === undefined) throw new Error("no text");
  expect(text.text.heading).toBe("A bank in two columns");
  expect(text.text.paragraphs.map((p) => p.says.length)).toEqual([2, 2]);

  const meta = JSON.stringify(chapterMeta(narrate(text.text), 1, project.names.length));
  // The fake narrator starts the first paragraph right after the heading, before the heading
  // animation ends, so lint finds the first play late. (Vitest transforms the chapter module, so
  // its lines are not checked here; runner.test.ts checks them under plain Node.)
  const linted = await buildChapter(capabilities, runner, project, 1, meta, { lint: true, text: text.text });
  expect(linted.diagnostics.map((d) => [d.severity, d.code, d.message])).toEqual([
    ["warning", "W-LINT-LATE", "the code below this say starts 1.0s after its first word"],
  ]);

  const built = await buildChapter(capabilities, runner, project, 1, meta, { text: text.text });
  expect(built.ok).toBe(true);
  // The video covers the fake narration: 22 words at a quarter second.
  expect(built.frames).toBeGreaterThanOrEqual(Math.ceil(5.5 * 15));

  const lottie: unknown = JSON.parse(built.lottie ?? "null");
  expect(lottie).toMatchObject({ fr: 15, ip: 0, op: built.frames, w: expect.any(Number), h: expect.any(Number) });
  expect(lottie).toHaveProperty("layers.0");
});

// Prints the rendered diagnostics of each chapter of this fixture project (reading it, then
// drawing it on its estimated narration), then of loading the broken entry module, as JSON (a
// list of strings). runner.test.ts runs it under plain Node: Vitest transforms modules, so its stack
// lines and columns would not be the chapter's.
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";

import type { Theme } from "@beff/lonim/text";
import { defineProject } from "@beff/lonim";
import { estimateNarration, renderDiagnostic } from "@beff/lonim/text";
import type { FsCapability } from "../../capabilities.ts";
import { projectsOf } from "../../project.ts";
import { buildChapter, chapterText, loadProjects } from "../../runner.ts";
import { Problems } from "../../problems.ts";
import errors from "./index.ts";

const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const theme: Theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};
const capabilities = Capabilities.create<FsCapability>({ fs });
const out: string[] = [];
const workspace = { root: ROOT, entry: "", output: "", theme };
for (const chapter of errors.chapters) {
  const [alone] = projectsOf({ root: ROOT, output: "" }, [
    defineProject({ title: "Errors", article: "", chapters: [chapter] }),
  ]);
  if (alone === undefined) throw new Error("no fixture project");
  const read = await chapterText(capabilities, workspace, alone, 1);
  const result =
    read.text === undefined
      ? read
      : await buildChapter(capabilities, workspace, alone, 1, estimateNarration("Errors", [read.text]), { lint: true });
  out.push(result.diagnostics.map(renderDiagnostic).join("\n"));
}
// An error while the entry module loads names its module line too.
const entry = fileURLToPath(new URL("../broken/index.ts", import.meta.url));
const [loaded] = await Promise.allSettled([loadProjects(capabilities, { root: ROOT, entry, output: "", theme })]);
if (loaded.status === "fulfilled") out.push("loaded");
else if (loaded.reason instanceof Problems) out.push(loaded.reason.diagnostics.map(renderDiagnostic).join("\n"));
else out.push(loaded.reason instanceof Error ? loaded.reason.message : JSON.stringify(loaded.reason));
console.log(JSON.stringify(out));

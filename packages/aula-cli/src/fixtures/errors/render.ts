// Prints the rendered diagnostics of each chapter of this fixture project (reading it, then
// drawing it on its estimated narration), then of loading the broken entry module, as JSON (a
// list of strings). runner.test.ts runs it under plain Node: Vitest transforms modules, so its stack
// lines and columns would not be the chapter's.
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";

import type { Theme } from "@beff/aula/text";
import { defineProject } from "@beff/aula";
import { estimateNarration, renderDiagnostic } from "@beff/aula/text";
import type { FsCapability } from "../../capabilities.ts";
import { projectsOf } from "../../project.ts";
import { buildChapter, chapterText, host, loadProjects } from "../../runner.ts";
import { diagnosticsOf } from "../../problems.ts";
import { importUserModule } from "@beff/aula/run";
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
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync } });
const out: string[] = [];
const workspace = { root: ROOT, entry: "", cache: "", theme };
for (const chapter of errors.chapters) {
  const [alone] = projectsOf({ root: ROOT, cache: "" }, [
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
// The CLI entry reports it as this does.
const loaded = await importUserModule(() => loadProjects(capabilities, { root: ROOT, entry, cache: "", theme }));
out.push(loaded._tag === "Right" ? "loaded" : diagnosticsOf(loaded.left, host(ROOT)).map(renderDiagnostic).join("\n"));
console.log(JSON.stringify(out));

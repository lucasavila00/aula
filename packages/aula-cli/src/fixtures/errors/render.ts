// Prints the rendered diagnostics of each chapter of this fixture project (reading it, then
// drawing it on its estimated narration), then of loading the broken project module, as JSON (a
// list of strings). runner.test.ts runs it under plain Node: Vitest transforms modules, so its stack
// lines and columns would not be the chapter's.
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";

import { defineProject } from "@beff/aula";
import { estimateNarration, renderDiagnostic } from "@beff/aula/text";
import type { FsCapability } from "../../capabilities.ts";
import { projectsOf } from "../../project.ts";
import { buildChapter, chapterText, host, loadProjects } from "../../runner.ts";
import { diagnosticsOf } from "../../problems.ts";
import { importUserModule } from "@beff/aula/run";
import errors from "./index.ts";
import { theme } from "./theme.ts";

const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync } });
const out: string[] = [];
const workspace = { root: ROOT };
for (const chapter of errors.chapters) {
  const [alone] = projectsOf(workspace, [defineProject({ title: "Errors", theme, chapters: [chapter] })]);
  if (alone === undefined) throw new Error("no fixture project");
  const read = await chapterText(capabilities, workspace, alone, 1);
  const result =
    read.text === undefined
      ? read
      : await buildChapter(capabilities, workspace, alone, 1, estimateNarration("Errors", [read.text]), {
          fps: 15,
          lint: true,
          lottiePath: null,
        });
  out.push(result.diagnostics.map(renderDiagnostic).join("\n"));
}
// A project module with a wrong default export names the module.
const broken = fileURLToPath(new URL("../broken/index.ts", import.meta.url));
// The CLI entry reports it as this does.
const loaded = await importUserModule(() => loadProjects(workspace, [broken]));
out.push(loaded._tag === "Right" ? "loaded" : diagnosticsOf(loaded.left, host(ROOT)).map(renderDiagnostic).join("\n"));
console.log(JSON.stringify(out));

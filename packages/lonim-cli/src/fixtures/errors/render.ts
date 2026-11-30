// Prints the rendered diagnostics of each chapter of this fixture project, then of loading the
// broken entry module, as JSON (a list of strings). runner.test.ts runs it under plain Node: Vitest transforms modules, so its stack
// lines and columns would not be the chapter's.
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";

import type { Theme } from "@beff/lonim/text";
import { renderDiagnostic } from "@beff/lonim/text";
import type { FsCapability } from "../../capabilities.ts";
import { projectsOf } from "../../project.ts";
import { loadProjects, chapterText } from "../../runner.ts";
import { Problems } from "../../problems.ts";
import errors from "./index.ts";

const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const [project] = projectsOf({ root: ROOT, output: "" }, [errors]);
if (project === undefined) throw new Error("no fixture project");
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
for (let index = 1; index <= project.chapters.length; index++) {
  const result = await chapterText(capabilities, { root: ROOT, entry: "", output: "", theme }, project, index);
  out.push(result.diagnostics.map(renderDiagnostic).join("\n"));
}
// An error while the entry module loads names its module line too.
const entry = fileURLToPath(new URL("../broken/index.ts", import.meta.url));
try {
  await loadProjects(capabilities, { root: ROOT, entry, output: "", theme });
  out.push("loaded");
} catch (e) {
  out.push(e instanceof Problems ? e.diagnostics.map(renderDiagnostic).join("\n") : String(e));
}
console.log(JSON.stringify(out));

// Prints the rendered diagnostics of each section of this fixture recipe as JSON (a list of
// strings). runner.test.ts runs it under plain Node: Vitest transforms modules, so its stack
// lines and columns would not be the scene's.
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";

import type { Theme } from "@beff/lonim/text";
import { renderDiagnostic } from "@beff/lonim/text";
import type { FsCapability } from "../../capabilities.ts";
import type { Recipe } from "../../recipe.ts";
import { sectionText } from "../../runner.ts";

const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const FOLDER = fileURLToPath(new URL(".", import.meta.url));
const names = (await fs.readdir(FOLDER, { withFileTypes: true }))
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .toSorted();
const recipe: Recipe = {
  folder: FOLDER,
  slug: "errors",
  title: "Errors",
  article: "",
  sections: names.map((n) => path.join(FOLDER, n)),
  names: ["00-title", ...names],
  output: "",
  readings: "",
};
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
for (let index = 1; index <= names.length; index++) {
  const result = await sectionText(capabilities, { root: ROOT, theme }, recipe, index);
  out.push(result.diagnostics.map(renderDiagnostic).join("\n"));
}
console.log(JSON.stringify(out));

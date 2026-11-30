// The project and its recipes: one folder per video, one subfolder per section.
//
// The project root is the nearest folder, from the working directory upward, whose
// `package.json` has an "lonim" field: {"recipes": [<folders of recipes>], "output":
// <folder>}, paths relative to that folder. Outputs, lock files and the file names in
// diagnostics are relative to the project root; the CLI runs from it.
//
// A recipe folder `<recipes>/<slug>/` holds the files that make one video:
// - `recipe.json`: `title` and `article` (the source wiki article);
// - `storyboard.md`: the storyboard header (recurring objects, symbols, colour rules);
// - `NN-<section-slug>/scene.ts`, one per section, in order;
// - `readings.json`: spoken forms for math, only if the script has math.
//
// Section 0, the title card, has no folder: its heading is the recipe title. All outputs of a
// recipe go to `<output>/<slug>/`.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "./capabilities.ts";
import { Parsers } from "./parsers.ts";

/** The name of section 0, the title card. */
export const TITLE = "00-title";

/** A project: absolute paths, and the specifier of its theme module (resolved from `root`). */
export interface Project {
  root: string;
  recipes: string[];
  output: string;
  theme: string;
}

/** One video. Paths are absolute. */
export interface Recipe {
  /** The recipe folder. */
  folder: string;
  /** The folder name. */
  slug: string;
  /** The video title (section 0). */
  title: string;
  /** The source wiki article. */
  article: string;
  /** The section folders `NN-<section-slug>/`, section 1 first. */
  sections: string[];
  /** The section names in narration order: the title card, then the section folders. */
  names: string[];
  /** The output folder `<output>/<slug>`. */
  output: string;
  /** The math readings file (it may not exist). */
  readings: string;
}

/** True when `file` exists. */
export async function exists(capabilities: Capabilities<FsCapability>, file: string): Promise<boolean> {
  try {
    await capabilities.fs.access(file);
    return true;
  } catch {
    return false;
  }
}

/** The project of `cwd`: the nearest folder upward whose package.json has an "lonim" field. */
export async function findProject(capabilities: Capabilities<FsCapability>, cwd: string): Promise<Project> {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    const file = path.join(dir, "package.json");
    if (await exists(capabilities, file)) {
      let data: unknown;
      try {
        data = JSON.parse(await capabilities.fs.readFile(file, "utf8"));
      } catch (e) {
        throw new Error(`${file}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
      }
      const parsed = Parsers.PackageJson.safeParse(data);
      if (!parsed.success) {
        throw new Error(
          `${file}: the "lonim" field must be {"recipes": [<folders of recipes>], "output": <folder>, "theme": <module with a \`theme\` export>}, paths and the module relative to this folder`,
        );
      }
      const config = parsed.data.lonim;
      if (config) {
        return {
          root: dir,
          recipes: config.recipes.map((r) => path.resolve(dir, r)),
          output: path.resolve(dir, config.output),
          theme: config.theme,
        };
      }
    }
    if (path.dirname(dir) === dir) {
      throw new Error(
        `No lonim project in ${cwd} or above: add an "lonim" field to the project's package.json: {"recipes": ["recipes"], "output": "narration", "theme": "<module with a \`theme\` export>"}`,
      );
    }
  }
}

/** A path relative to the project root, as diagnostics name files. */
export function relative(project: Project, file: string): string {
  return path.relative(project.root, file);
}

/** True for a section folder name: `NN-…`. */
export function isSection(name: string): boolean {
  return /^[0-9]{2}-/.test(name);
}

/** The scene file of a section folder. */
export function sceneFile(folder: string): string {
  return path.join(folder, "scene.ts");
}

async function sectionFolders(capabilities: Capabilities<FsCapability>, folder: string): Promise<string[]> {
  const entries = await capabilities.fs.readdir(folder, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory() && isSection(e.name))
    .map((e) => path.join(folder, e.name))
    .toSorted();
}

/** The recipe at the folder `name` (relative to `cwd`), or the recipe `name` in one of the
 * project's recipe folders. */
export async function loadRecipe(
  capabilities: Capabilities<FsCapability>,
  project: Project,
  name: string,
  cwd: string,
): Promise<Recipe> {
  const has = (folder: string): Promise<boolean> => exists(capabilities, path.join(folder, "recipe.json"));
  let folder = path.resolve(cwd, name);
  if (!(await has(folder))) {
    const candidates = project.recipes.map((r) => path.join(r, name));
    const found = await Promise.all(candidates.map(has));
    folder = candidates[found.indexOf(true)] ?? path.join(project.recipes[0] ?? project.root, name);
  }
  const file = path.join(folder, "recipe.json");
  let text: string;
  try {
    text = await capabilities.fs.readFile(file, "utf8");
  } catch {
    throw new Error(`No recipe '${name}': ${file} does not exist`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`${file}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
  const parsed = Parsers.RecipeJson.safeParse(data, { disallowExtraProperties: true });
  if (!parsed.success) throw new Error(`${file} must have the text fields ["article", "title"] and no others`);
  const real = await capabilities.fs.realpath(folder);
  const slug = path.basename(real);
  const sections = await sectionFolders(capabilities, real);
  return {
    folder: real,
    slug,
    title: parsed.data.title,
    article: parsed.data.article,
    sections,
    names: [TITLE, ...sections.map((s) => path.basename(s))],
    output: path.join(project.output, slug),
    readings: path.join(real, "readings.json"),
  };
}

/** The recipes in `folder`, by folder name; without one, those of every recipe folder of the
 * project, folder by folder. */
export async function allRecipes(
  capabilities: Capabilities<FsCapability>,
  project: Project,
  folder?: string,
): Promise<Recipe[]> {
  const folders = folder === undefined ? project.recipes : [folder];
  const out: Recipe[] = [];
  for (const f of folders) {
    let names: string[];
    try {
      names = await capabilities.fs.readdir(f);
    } catch (e) {
      throw new Error(`${f}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
    const paths = names.map((n) => path.join(f, n)).toSorted();
    for (const p of paths) {
      if (await exists(capabilities, path.join(p, "recipe.json")))
        out.push(await loadRecipe(capabilities, project, p, p));
    }
  }
  return out;
}

/** The storyboard header (`storyboard.md`), or `# <title>` without one. */
export async function header(capabilities: Capabilities<FsCapability>, recipe: Recipe): Promise<string> {
  try {
    return await capabilities.fs.readFile(path.join(recipe.folder, "storyboard.md"), "utf8");
  } catch {
    return `# ${recipe.title}\n`;
  }
}

/** Writes `text` into the recipe's output folder as `file` if it changed; returns its path. */
export async function writeOutput(
  capabilities: Capabilities<FsCapability>,
  recipe: Recipe,
  file: string,
  text: string,
): Promise<string> {
  const target = path.join(recipe.output, file);
  await capabilities.fs.mkdir(path.dirname(target), { recursive: true });
  let old: string | null = null;
  try {
    old = await capabilities.fs.readFile(target, "utf8");
  } catch {
    old = null;
  }
  if (old !== text) await capabilities.fs.writeFile(target, text);
  return target;
}

/** The section index of `name`: a folder name such as `02-the-run`, or its number. */
export function sectionIndex(names: readonly string[], name: string): number {
  const at = names.indexOf(name);
  if (at >= 0) return at;
  if (/^[0-9]+$/.test(name) && Number(name) < names.length) return Number(name);
  throw new Error(`${name} is not one of [${names.map((n) => JSON.stringify(n)).join(", ")}]`);
}

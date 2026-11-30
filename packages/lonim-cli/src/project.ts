// The workspace and its projects. A project is one video: a module whose default export is
// made by `defineProject` (in @beff/lonim), with its sections in order.
//
// The workspace root is the nearest folder, from the working directory upward, whose
// `package.json` has an "lonim" field: {"entry": <module>, "output": <folder>, "theme":
// <module>}, paths relative to that folder. The entry module's default export is the list of
// the workspace's projects. Outputs, lock files and the file names in diagnostics are relative
// to the workspace root; the CLI runs from it.
//
// A command names a project by the slug of its title or by its index in the entry's list.
// Section 0, the title card, has no scene: its heading is the project title. All outputs of a
// project go to `<output>/<slug>/`.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ProjectDefinition, SceneDefinition } from "@beff/lonim";
import type { FsCapability } from "./capabilities.ts";
import { Parsers } from "./parsers.ts";

/** The name of section 0, the title card. */
export const TITLE = "00-title";

/** A workspace: absolute paths, and the specifier of its theme module (resolved from `root`). */
export interface Workspace {
  root: string;
  /** The entry module: its default export lists the projects. */
  entry: string;
  output: string;
  theme: string;
}

/** One video. Paths are absolute. */
export interface Project {
  /** The module that calls defineProject. */
  file: string;
  /** The folder of that module. */
  folder: string;
  /** The slug of the title: the project's name in commands and outputs. */
  slug: string;
  /** The video title (section 0). */
  title: string;
  /** The source article. */
  article: string;
  /** The storyboard header. */
  storyboard: string;
  /** Spoken forms of math: LaTeX to English. */
  readings: Readonly<Record<string, string>>;
  /** The section scenes, section 1 first. */
  sections: readonly SceneDefinition[];
  /** The section names in narration order: the title card, then `NN-<heading slug>`. */
  names: string[];
  /** The output folder `<output>/<slug>`. */
  output: string;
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

/** The workspace of `cwd`: the nearest folder upward whose package.json has an "lonim" field. */
export async function findWorkspace(capabilities: Capabilities<FsCapability>, cwd: string): Promise<Workspace> {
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
          `${file}: the "lonim" field must be {"entry": <module that lists the projects>, "output": <folder>, "theme": <module with a \`theme\` export>}, paths relative to this folder`,
        );
      }
      const config = parsed.data.lonim;
      if (config) {
        return {
          root: dir,
          entry: path.resolve(dir, config.entry),
          output: path.resolve(dir, config.output),
          theme: config.theme,
        };
      }
    }
    if (path.dirname(dir) === dir) {
      throw new Error(
        `No lonim workspace in ${cwd} or above: add an "lonim" field to the workspace's package.json: {"entry": "videos.ts", "output": "narration", "theme": "<module with a \`theme\` export>"}`,
      );
    }
  }
}

/** A path relative to the workspace root, as diagnostics name files. */
export function relative(workspace: Pick<Workspace, "root">, file: string): string {
  return path.relative(workspace.root, file);
}

/** The slug of a title or heading: lower-case words joined by `-`. */
export function slugOf(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The projects of the entry module's default export, `definitions` (checked by the caller). */
export function projectsOf(
  workspace: Pick<Workspace, "root" | "output">,
  definitions: readonly ProjectDefinition[],
): Project[] {
  const out: Project[] = [];
  for (const d of definitions) {
    const slug = slugOf(d.title);
    const twin = out.find((p) => p.slug === slug);
    if (twin !== undefined) {
      throw new Error(
        `${relative(workspace, d.place.file)}:${String(d.place.line)}: the title ${JSON.stringify(d.title)} has the slug ${slug}, like ${JSON.stringify(twin.title)} in ${relative(workspace, twin.file)}: give each project its own title`,
      );
    }
    const names = d.sections.map((s, i) => `${String(i + 1).padStart(2, "0")}-${slugOf(s.chapter.heading)}`);
    out.push({
      file: d.place.file,
      folder: path.dirname(d.place.file),
      slug,
      title: d.title,
      article: d.article,
      storyboard: d.storyboard,
      readings: d.readings,
      sections: d.sections,
      names: [TITLE, ...names],
      output: path.join(workspace.output, slug),
    });
  }
  return out;
}

/** The project `name`: the slug of its title, or its index in the entry's list. */
export function pickProject(projects: readonly Project[], name: string): Project {
  const found = projects.find((p) => p.slug === name) ?? (/^[0-9]+$/.test(name) ? projects[Number(name)] : undefined);
  if (found === undefined) {
    throw new Error(
      `No project '${name}': use one of [${projects.map((p) => p.slug).join(", ")}], or an index from 0 to ${String(projects.length - 1)}`,
    );
  }
  return found;
}

/** The storyboard header: `# <title>`, then the project's storyboard. */
export function header(project: Project): string {
  const body = project.storyboard.trim();
  return body === "" ? `# ${project.title}\n` : `# ${project.title}\n\n${body}\n`;
}

/** Writes the project's readings as the narration reads them (`readings.json` in its output
 * folder); returns its path, or null when the project has no readings. */
export async function writeReadings(
  capabilities: Capabilities<FsCapability>,
  project: Project,
): Promise<string | null> {
  if (Object.keys(project.readings).length === 0) return null;
  return writeOutput(capabilities, project, "readings.json", `${JSON.stringify(project.readings, null, 2)}\n`);
}

/** Writes `text` into the project's output folder as `file` if it changed; returns its path. */
export async function writeOutput(
  capabilities: Capabilities<FsCapability>,
  project: Project,
  file: string,
  text: string,
): Promise<string> {
  const target = path.join(project.output, file);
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

/** The section index of `name`: a section name such as `02-the-run`, or its number. */
export function sectionIndex(names: readonly string[], name: string): number {
  const at = names.indexOf(name);
  if (at >= 0) return at;
  if (/^[0-9]+$/.test(name) && Number(name) < names.length) return Number(name);
  throw new Error(`${name} is not one of [${names.map((n) => JSON.stringify(n)).join(", ")}]`);
}

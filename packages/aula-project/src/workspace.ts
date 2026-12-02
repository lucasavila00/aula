// The projects of a tree of files, as the web app runs them: its `index.ts` (a project folder or a
// project zip), and the `index.ts` of each subfolder. Each load bundles the project modules
// afresh from the files (@beff/aula-bundle), imports the bundle with the caller's `ModulesLike`,
// and runs the chapters on the engine with the same functions as the CLI.

import * as Engine from "@beff/aula";
import type { Either } from "@beff/aula/errors";
import { diagnosticOf, type Host, importUserModule, loadEngine } from "@beff/aula/run";
import {
  type ChapterText,
  type Diagnostic,
  type Narration,
  type NarrationWait,
  narrationScript,
  type ScriptCue,
} from "@beff/aula/text";
import { bundle, type Bundle, type Esbuild, type ImportMap, projectModules, type Tree } from "@beff/aula-bundle";

/** The files of a workspace: a tree, and its name (the opened folder or zip). */
export interface WorkspaceFiles extends Tree {
  name(): Promise<string>;
}

/** Loads a bundle as a module: its exports, and the URL its stack frames carry (the caller maps
 * them back through the bundle's source map). */
export interface ModulesLike {
  load(bundle: Bundle): Promise<{ url: string; exports: unknown }>;
}

/** One project of the workspace, as the engine runs it. */
export interface LocalProject {
  /** The name of the project folder: the subfolder, or the opened folder or zip for a project
   * at the root. */
  name: string;
  title: string;
  /** Chapter count, the title card included. */
  chapters: number;
  /** The title of each chapter: the project title (the title card), then each heading. */
  titles: string[];
  /** The narration script of the engine, from the chapters' texts; a Left has the
   * diagnostics. */
  script(): Either<Diagnostic[], { script: ScriptCue[][] }>;
  /** Chapter `index` drawn against its narration, or the narration of its first cues (a
   * prefix: the chapter is drawn up to the narrated end); a Left has the diagnostics. */
  render(index: number, narration: Narration): Either<Diagnostic[], DrawnChapter>;
}

/** A chapter drawn against its narration. */
interface DrawnChapter {
  /** The Lottie JSON. */
  lottie: string;
  /** The waits of the narration, while a move that is longer than its say ends: the audio
   * gets them (`withWaits`). */
  waits: NarrationWait[];
  /** A warning at each move that the narration waits for 1 second or more. */
  warnings: Diagnostic[];
}

/** The host of a workspace whose code runs from bundles: `frames` maps the bundles' frames back to
 * the workspace's files (paths from its root), and a frame in any other script (a URL) is glue.
 * There are no files to look at, so each path is taken as a file. */
export const workspaceHost = (frames: Host["frames"]): Host => ({
  frames,
  name: (file) => (/^[a-z][a-z0-9+.-]*:/.test(file) ? undefined : file),
  exists: () => true,
});

const propertyOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** The module that the page writes: it imports every project module and lists the projects. */
const LIST = "aula-projects.ts";

/** The projects in `files`, run with `esbuild` and named by `host` (the bundles' frames mapped
 * back to the workspace's files): the folder's own project and the project of each
 * subfolder. `player` maps the packages that the page provides (`@beff/aula`
 * and `@beff/aula-method`) to the URLs of their modules. A Left has the diagnostics of the
 * workspace's code (a bundle or a module error), at its line; the build shows them. It loads
 * the engine first: the projects' code calls it. */
export async function loadProjects(
  files: WorkspaceFiles,
  host: Host,
  modules: ModulesLike,
  esbuild: Esbuild,
  player: ImportMap,
): Promise<Either<Diagnostic[], LocalProject[]>> {
  const found = await projectModules(files);
  if (found.length === 0) {
    throw new Error("no project here: open a folder that has index.ts, or whose subfolders have index.ts");
  }
  // One bundle for all the projects, so they share one copy of each kit.
  const list = [
    ...found.map((module, i) => `import p${String(i)} from ${JSON.stringify(`./${module}`)};`),
    `export default [${found.map((_, i) => `p${String(i)}`).join(", ")}];`,
  ].join("\n");
  const tree = {
    read: (path: string) => (path === LIST ? Promise.resolve(list) : files.read(path)),
    list: (folder: string) => files.list(folder),
  };
  const [bundled] = await Promise.all([bundle(esbuild, tree, LIST, player), loadEngine()]);
  if (bundled._tag === "Left") return bundled;
  const loaded = await importUserModule(() => modules.load(bundled.right));
  if (loaded._tag === "Left") return { _tag: "Left", left: [diagnosticOf(loaded.left, LIST, host)] };
  const exported = propertyOf(loaded.right.exports, "default");
  if (!Array.isArray(exported)) throw new Error(`${LIST} has no list of projects`);
  const root = await files.name();
  const out = exported.map((definition: unknown, i) => {
    if (!Engine.isProjectDefinition(definition)) {
      throw new Error(
        `the default export of ${found[i] ?? ""} is not made by defineProject: write \`export default defineProject({ title, theme, chapters: [ … ] })\``,
      );
    }
    const module = found[i] ?? "";
    return localProject(module === "index.ts" ? root : module.slice(0, -"/index.ts".length), definition, host);
  });
  return { _tag: "Right", right: out };
}

/** One project, run on the engine. */
function localProject(name: string, definition: Engine.ProjectDefinition, host: Host): LocalProject {
  const count = definition.chapters.length + 1;
  return {
    name,
    title: definition.title,
    chapters: count,
    titles: [definition.title, ...definition.chapters.map((c) => c.heading)],
    script: () => {
      const chapters: ChapterText[] = [];
      for (const i of definition.chapters.keys()) {
        const run = Engine.readChapter(definition, i + 1, { host });
        if (run.value === undefined) return { _tag: "Left", left: run.diagnostics };
        chapters.push(run.value);
      }
      const script = narrationScript(definition.title, chapters);
      return { _tag: "Right", right: { script } };
    },
    render: (index, narration) => {
      const run = Engine.renderChapter(definition, index, { host, narration });
      if (!run.ok || run.value === undefined) return { _tag: "Left", left: run.diagnostics };
      const { lottie, waits, diagnostics } = run.value;
      return { _tag: "Right", right: { lottie, waits, warnings: diagnostics } };
    },
  };
}

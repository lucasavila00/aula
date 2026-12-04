// The projects of a tree of files, as the web app runs them, in the order of the playlist
// (`projectModules`): its `index.ts` (a project folder or a project zip), or the `index.ts` of
// each subfolder and of each section. Each load bundles the project modules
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
  type PlayedEmbed,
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
  /** The name of the project folder without its order prefix: the subfolder, or the opened
   * folder or zip for a project at the root. */
  name: string;
  /** Its folder, as a path from the workspace root ("" for a project at the root): the paths of
   * its files (the clips of its `embed` rows) start here. */
  folder: string;
  /** The heading of its section, when it is in one. */
  section?: string;
  title: string;
  /** Chapter count, the title card included. */
  chapters: number;
  /** The title of each chapter: the project title (the title card), then each heading. */
  titles: string[];
  /** `script` after it reads the files that the texts of the chapters ask for (the clips of the
   * `embed` rows, in the web build), which the engine cannot read at once. It runs `script` once
   * when no file is missing. A host with synchronous files has none: the build calls `script`. */
  readScript?(): Promise<Either<Diagnostic[], { script: ScriptCue[][] }>>;
  /** Reads the files that the moves of chapter `index` ask for (the pictures of `m.Image`: a move
   * makes them, and `script` runs no move), before `render` draws it. `walk` finds them. A host
   * with synchronous files has none. */
  readChapter?(index: number): Promise<void>;
  /** Runs the moves of chapter `index` with no clock and no frames, so that the host sees the files
   * that they ask for. `readChapter` calls it. */
  walk?(index: number): void;
  /** The narration script of the engine, from the chapters' texts; a Left has the
   * diagnostics. */
  script(): Either<Diagnostic[], { script: ScriptCue[][] }>;
  /** Chapter `index` drawn against its narration; a Left has the diagnostics. */
  render(index: number, narration: Narration): Either<Diagnostic[], DrawnChapter>;
}

/** A chapter drawn against its narration. */
interface DrawnChapter {
  /** The Lottie JSON. */
  lottie: string;
  /** The waits of the narration, while a move that is longer than its say ends: the audio
   * gets them (`withWaits`). */
  waits: NarrationWait[];
  /** The clips of its `embed` rows that play, in order. */
  embeds: PlayedEmbed[];
  /** The background of its theme: the clips of its `embed` rows sit on it. */
  background: string;
  /** A warning at each move that the narration waits for 1 second or more. */
  warnings: Diagnostic[];
}

/** The host of a workspace whose code runs from bundles: `frames` maps the bundles' frames back to
 * the workspace's files (paths from its root), and a frame in any other script (a URL) is glue.
 * There are no files to look at, so each path is taken as a file. */
export const workspaceHost = (frames: Host["frames"], media?: Host["media"]): Host => ({
  frames,
  name: (file) => (/^[a-z][a-z0-9+.-]*:/.test(file) ? undefined : file),
  exists: () => true,
  ...(media ? { media } : {}),
});

const propertyOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** The module that the page writes: it imports every project module and lists the projects. */
const LIST = "aula-projects.ts";

/** The projects in `files`, in the order of the playlist, run with `esbuild` and named by `host`
 * (the bundles' frames mapped back to the workspace's files): the folder's own project, or the
 * project of each subfolder and section. `player` maps the packages that the page provides (`@beff/aula`
 * and `@beff/aula-method`) to the URLs of their modules. A Left has the diagnostics of the
 * workspace's code (a bundle or a module error, or two projects with one name), at its line; the build shows them. It loads
 * the engine first: the projects' code calls it. `engineLoaded` is called when the engine is
 * loaded, before the projects run (the web app's splash shows it). */
export async function loadProjects(
  files: WorkspaceFiles,
  host: Host,
  modules: ModulesLike,
  esbuild: Esbuild,
  player: ImportMap,
  engineLoaded?: () => void,
): Promise<Either<Diagnostic[], LocalProject[]>> {
  const root = await files.name();
  const listed = await projectModules(files, root);
  if (listed._tag === "Left") return listed;
  const found = listed.right.map((project) => project.module);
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
  const [bundled] = await Promise.all([
    bundle(esbuild, tree, LIST, player),
    loadEngine().then(() => {
      engineLoaded?.();
    }),
  ]);
  if (bundled._tag === "Left") return bundled;
  const loaded = await importUserModule(() => modules.load(bundled.right));
  if (loaded._tag === "Left") return { _tag: "Left", left: [diagnosticOf(loaded.left, LIST, host)] };
  const exported = propertyOf(loaded.right.exports, "default");
  if (!Array.isArray(exported)) throw new Error(`${LIST} has no list of projects`);
  const out = exported.map((definition: unknown, i) => {
    if (!Engine.isProjectDefinition(definition)) {
      throw new Error(
        `the default export of ${found[i] ?? ""} is not made by defineProject: write \`export default defineProject({ title, theme, chapters: [ … ] })\``,
      );
    }
    const { name, section, module } = listed.right[i] ?? { name: "", module: "index.ts" };
    return localProject(name, folderOfModule(module), section, definition, host);
  });
  return { _tag: "Right", right: out };
}

/** The folder of a project module (a path from the root of the workspace): "" for `index.ts`. */
const folderOfModule = (module: string): string => module.slice(0, Math.max(0, module.lastIndexOf("/")));

/** One project, run on the engine. */
function localProject(
  name: string,
  folder: string,
  section: string | undefined,
  definition: Engine.ProjectDefinition,
  host: Host,
): LocalProject {
  const count = definition.chapters.length + 1;
  return {
    name,
    folder,
    ...(section === undefined ? {} : { section }),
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
      const script = narrationScript(definition, chapters);
      return { _tag: "Right", right: { script } };
    },
    walk: (index) => {
      if (index > 0) Engine.checkChapter(definition, index, { host });
    },
    render: (index, narration) => {
      const run = Engine.renderChapter(definition, index, { host, narration });
      if (!run.ok || run.value === undefined) return { _tag: "Left", left: run.diagnostics };
      const { lottie, waits, embeds, diagnostics } = run.value;
      return {
        _tag: "Right",
        right: {
          lottie,
          waits,
          embeds,
          background: (definition.theme ?? Engine.m.theme).background,
          warnings: diagnostics,
        },
      };
    },
  };
}

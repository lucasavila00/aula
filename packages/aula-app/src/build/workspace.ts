// The projects of a tree of files, run in the browser. The tree is one project folder (a project
// zip: `index.ts` at its root) or a workspace (each `projects/<folder>/index.ts`). Each load
// bundles the project modules afresh from the files (@beff/aula-cli's bundle.ts), imports the
// bundle, and runs the chapters on the engine in this page with the same readChapter and
// renderChapter as the CLI's runner.

import * as Engine from "@beff/aula";
import type { NarrationScript } from "@beff/aula-narration";
import type { Either } from "@beff/aula/errors";
import { chapterMeta, diagnosticOf, type Host, importUserModule, slugOf } from "@beff/aula/run";
import {
  type ChapterText,
  type Diagnostic,
  estimateNarration,
  narrationScript,
  renderDiagnostic,
} from "@beff/aula/text";
import type { FilesLike } from "../capabilities.ts";
import { Parsers } from "../parsers.ts";
import { bundle, type Bundle, type Esbuild, type ImportMap, projectModules } from "@beff/aula-cli/src/bundle.ts";
import { mapStack } from "./callsites.ts";
import type { ChapterMeta, Estimate } from "./narration.ts";

/** Loads a bundle as a module: its exports, and the URL its stack frames carry (whose source
 * map callsites.ts then knows). */
export interface ModulesLike {
  load(bundle: Bundle): Promise<{ url: string; exports: unknown }>;
}

/** One project of the workspace, as the engine runs it. */
export interface LocalProject {
  slug: string;
  title: string;
  /** Chapter count, the title card included. */
  chapters: number;
  /** The narration script and its estimate, both from the engine, from the chapters' texts; a
   * Left has the diagnostics' text. */
  script(): Either<string, { script: NarrationScript; estimate: Estimate }>;
  /** The Lottie JSON of chapter `index` against the narration of the first cues of that chapter
   * alone (a partial render: the chapter is drawn up to the narrated end); a Left has the
   * diagnostics' text. */
  render(index: number, meta: ChapterMeta): Either<string, string>;
}

/** How the browser names stack frames: the bundles' frames map back to the workspace's files
 * (paths from its root); a frame in any other script (a URL) is glue. */
const HOST: Host = {
  name: (file) => (/^[a-z][a-z0-9+.-]*:/.test(file) ? undefined : file),
  stack: (error) => mapStack(error.stack ?? ""),
};

const texts = (diagnostics: readonly Diagnostic[]): string => diagnostics.map((d) => renderDiagnostic(d)).join("\n");

const propertyOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** The module that the page writes: it imports every project module and lists the projects. */
const LIST = "aula-projects.ts";

/** The projects in `files`, run with `esbuild`: the one project of a project folder (a zip), or
 * every project of a workspace. `player` maps the packages that the page provides (`@beff/aula`
 * and `@beff/aula-method`) to the URLs of their modules. A Left has the error of the workspace's
 * code (a bundle or a module error) as text, at its line; the build shows it. */
export async function loadProjects(
  files: FilesLike,
  modules: ModulesLike,
  esbuild: Esbuild,
  player: ImportMap,
): Promise<Either<string, LocalProject[]>> {
  const found = await projectModules(files);
  if (found.length === 0) {
    throw new Error(
      "no project here: open a project folder (it has index.ts) or a workspace (it has projects/<name>/index.ts)",
    );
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
  const bundled = await bundle(esbuild, tree, LIST, player);
  if (bundled._tag === "Left") return bundled;
  const loaded = await importUserModule(() => modules.load(bundled.right));
  if (loaded._tag === "Left") return { _tag: "Left", left: renderDiagnostic(diagnosticOf(loaded.left, LIST, HOST)) };
  const exported = propertyOf(loaded.right.exports, "default");
  if (!Array.isArray(exported)) throw new Error(`${LIST} has no list of projects`);
  const out = exported.map((definition: unknown, i) => {
    if (!Engine.isProjectDefinition(definition)) {
      throw new Error(
        `the default export of ${found[i] ?? ""} is not made by defineProject: write \`export default defineProject({ title, theme, chapters: [ … ] })\``,
      );
    }
    return localProject(definition);
  });
  return { _tag: "Right", right: out };
}

/** One project, run on the engine. */
function localProject(definition: Engine.ProjectDefinition): LocalProject {
  const count = definition.chapters.length + 1;
  return {
    slug: slugOf(definition.title),
    title: definition.title,
    chapters: count,
    script: () => {
      const chapters: ChapterText[] = [];
      for (const i of definition.chapters.keys()) {
        const run = Engine.readChapter(definition, i + 1, { host: HOST });
        if (run.value === undefined) return { _tag: "Left", left: texts(run.diagnostics) };
        chapters.push(run.value);
      }
      const estimate = Parsers.Estimate.parse(JSON.parse(estimateNarration(definition.title, chapters)));
      return { _tag: "Right", right: { script: { cues: narrationScript(definition.title, chapters) }, estimate } };
    },
    render: (index, meta) => {
      const metaJson = JSON.stringify(chapterMeta(meta, index, count));
      const run = Engine.renderChapter(definition, index, { host: HOST, metaJson, partial: true });
      if (!run.ok || run.value === undefined) return { _tag: "Left", left: texts(run.diagnostics) };
      return { _tag: "Right", right: run.value.lottie };
    },
  };
}

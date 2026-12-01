// The workspace, run in the browser: the "aula" field of its package.json names the entry
// module (its default export lists the projects, or is one project) and the kit (the module whose
// `theme` export styles the chrome). Each load bundles the kit and the entry module afresh from the files
// (@beff/aula-cli's bundle.ts), imports them, and runs the chapters on the engine in this page with the same
// readChapter and renderChapter as the CLI's runner.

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
  type Theme,
} from "@beff/aula/text";
import type { FilesLike } from "../capabilities.ts";
import { Parsers } from "../parsers.ts";
import { bundle, type Bundle, type Esbuild, type ImportMap, resolvePackage } from "@beff/aula-cli/src/bundle.ts";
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

/** The projects of the workspace in `files`, run with `esbuild`. `player` maps the packages that
 * the page provides (`@beff/aula` and `@beff/aula-method`) to the URLs of their modules. A Left
 * has the error of the workspace's code (a bundle or a module error) as text, at its line; the
 * build shows it. */
export async function loadProjects(
  files: FilesLike,
  modules: ModulesLike,
  esbuild: Esbuild,
  player: ImportMap,
): Promise<Either<string, LocalProject[]>> {
  const text = await files.read("package.json");
  if (text === null) throw new Error("the workspace has no package.json");
  const config = Parsers.PackageJson.parse(JSON.parse(text)).aula;
  if (!config) throw new Error('the package.json has no "aula" field: this is not a aula workspace');
  const load = async (
    entry: string,
    imports: ImportMap,
  ): Promise<Either<string, { url: string; exports: unknown }>> => {
    const bundled = await bundle(esbuild, files, entry, imports);
    if (bundled._tag === "Left") return bundled;
    const loaded = await importUserModule(() => modules.load(bundled.right));
    if (loaded._tag === "Left") return { _tag: "Left", left: renderDiagnostic(diagnosticOf(loaded.left, entry, HOST)) };
    return loaded;
  };
  // The kit first: the entry's modules import it by name.
  const kit = await load(await resolvePackage(files, config.theme), player);
  if (kit._tag === "Left") return kit;
  const theme = propertyOf(kit.right.exports, "theme");
  if (!Parsers.Theme.validate(theme)) throw new Error(`${config.theme} has no \`theme\` export`);
  const entry = config.entry.replace(/^\.\//, "");
  const projects = await load(entry, { ...player, [config.theme]: kit.right.url });
  if (projects._tag === "Left") return projects;
  const exported = propertyOf(projects.right.exports, "default");
  const list: unknown = Engine.isProjectDefinition(exported) ? [exported] : exported;
  if (!Array.isArray(list)) {
    throw new Error(`${entry} has no default export that is a project or lists the projects`);
  }
  const out = list.map((definition: unknown, i) => {
    if (!Engine.isProjectDefinition(definition)) {
      throw new Error(`item ${String(i)} of the default export of ${entry} is not made by defineProject`);
    }
    return localProject(definition, theme);
  });
  return { _tag: "Right", right: out };
}

/** One project, run on the engine. */
function localProject(definition: Engine.ProjectDefinition, theme: Theme): LocalProject {
  const count = definition.chapters.length + 1;
  return {
    slug: slugOf(definition.title),
    title: definition.title,
    chapters: count,
    script: () => {
      const chapters: ChapterText[] = [];
      for (const i of definition.chapters.keys()) {
        const run = Engine.readChapter(definition, i + 1, { theme, host: HOST });
        if (run.value === undefined) return { _tag: "Left", left: texts(run.diagnostics) };
        chapters.push(run.value);
      }
      const estimate = Parsers.Estimate.parse(JSON.parse(estimateNarration(definition.title, chapters)));
      return { _tag: "Right", right: { script: { cues: narrationScript(definition.title, chapters) }, estimate } };
    },
    render: (index, meta) => {
      const metaJson = JSON.stringify(chapterMeta(meta, index, count));
      const run = Engine.renderChapter(definition, index, { theme, host: HOST, metaJson, partial: true });
      if (!run.ok || run.value === undefined) return { _tag: "Left", left: texts(run.diagnostics) };
      return { _tag: "Right", right: run.value.lottie };
    },
  };
}

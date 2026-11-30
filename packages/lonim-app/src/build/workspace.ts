// The workspace, run in the browser: the "lonim" field of its package.json names the entry
// module (its default export lists the projects) and the kit (the module whose `theme` export
// styles the chrome). Each load bundles the kit and the entry module afresh from the files
// (bundle.ts), imports them, and runs the chapters on the engine in this page with the same
// readChapter and renderChapter as the CLI's runner.

import type { Capability } from "@beff/diy";

import * as Engine from "@beff/lonim";
import type { NarrationScript } from "@beff/lonim-narration";
import { parseJson } from "@beff/lonim/errors";
import { chapterMeta, diagnosticOf, type Host, slugOf } from "@beff/lonim/run";
import { estimateNarration, narrationScript, renderDiagnostic, type Diagnostic, type Theme } from "@beff/lonim/text";
import type { FilesLike } from "../capabilities.ts";
import { Parsers } from "../parsers.ts";
import { bundle, type Bundle, type Esbuild, resolvePackage } from "./bundle.ts";
import { mapStack } from "./callsites.ts";
import type { ChapterMeta, Estimate } from "./narration.ts";

/** Loads a bundle as a module: its exports, and the URL its stack frames carry (whose source
 * map callsites.ts then knows). */
export interface ModulesLike {
  load(bundle: Bundle): Promise<{ url: string; exports: unknown }>;
}
export type ModulesCapability = Capability<"modules", ModulesLike>;

/** One project of the workspace, as the engine runs it. */
export interface LocalProject {
  slug: string;
  title: string;
  /** Chapter count, the title card included. */
  chapters: number;
  /** The narration script and its estimate, both from the engine, from the chapters' texts. */
  script(): { script: NarrationScript; estimate: Estimate };
  /** The Lottie JSON of chapter `index` against the narration of that chapter alone; throws
   * the diagnostics' text. */
  render(index: number, meta: ChapterMeta): string;
}

/** How the browser names stack frames: the bundles' frames map back to the workspace's files
 * (paths from its root); a frame in any other script (a URL) is glue. */
export const HOST: Host = {
  name: (file) => (/^[a-z][a-z0-9+.-]*:/.test(file) ? undefined : file),
  stack: (error) => mapStack(error.stack ?? ""),
};

const texts = (diagnostics: readonly Diagnostic[]): string => diagnostics.map((d) => renderDiagnostic(d)).join("\n");

const propertyOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** The projects of the workspace in `files`, run with `esbuild` and the engine module at
 * `engineUrl`. */
export async function loadProjects(
  files: FilesLike,
  modules: ModulesLike,
  esbuild: Esbuild,
  engineUrl: string,
): Promise<LocalProject[]> {
  const text = await files.read("package.json");
  if (text === null) throw new Error("the workspace has no package.json");
  const config = Parsers.PackageJson.parse(parseJson(text, "package.json", "correct the JSON of this file")).lonim;
  if (!config) throw new Error('the package.json has no "lonim" field: this is not a lonim workspace');
  const load = async (entry: string, imports: Record<string, string>): Promise<{ url: string; exports: unknown }> => {
    const loaded = await bundle(esbuild, files, entry, imports);
    try {
      return await modules.load(loaded);
      // oxlint-disable-next-line lonim/no-catch -- the engine host: an error of a module becomes a diagnostic at its line
    } catch (error) {
      throw new Error(renderDiagnostic(diagnosticOf(error, entry, HOST)), { cause: error });
    }
  };
  // The kit first: the entry's modules import it by name.
  const kit = await load(await resolvePackage(files, config.theme), { "@beff/lonim": engineUrl });
  const theme = propertyOf(kit.exports, "theme");
  if (!Parsers.Theme.validate(theme)) throw new Error(`${config.theme} has no \`theme\` export`);
  const entry = config.entry.replace(/^\.\//, "");
  const list = propertyOf(
    (await load(entry, { "@beff/lonim": engineUrl, [config.theme]: kit.url })).exports,
    "default",
  );
  if (!Array.isArray(list)) throw new Error(`${entry} has no default export that lists the projects`);
  return list.map((definition: unknown, i) => {
    if (!Engine.isProjectDefinition(definition)) {
      throw new Error(`item ${String(i)} of the default export of ${entry} is not made by defineProject`);
    }
    return localProject(definition, theme);
  });
}

/** One project, run on the engine. */
function localProject(definition: Engine.ProjectDefinition, theme: Theme): LocalProject {
  const count = definition.chapters.length + 1;
  return {
    slug: slugOf(definition.title),
    title: definition.title,
    chapters: count,
    script: () => {
      const chapters = definition.chapters.map((_, i) => {
        const run = Engine.readChapter(definition, i + 1, { theme, host: HOST });
        if (run.value === undefined) throw new Error(texts(run.diagnostics));
        return run.value;
      });
      return {
        script: { cues: narrationScript(definition.title, chapters) },
        estimate: Parsers.Estimate.parse(JSON.parse(estimateNarration(definition.title, chapters))),
      };
    },
    render: (index, meta) => {
      const metaJson = JSON.stringify(chapterMeta(meta, index, count));
      const run = Engine.renderChapter(definition, index, { theme, host: HOST, metaJson });
      if (!run.ok || run.value === undefined) throw new Error(texts(run.diagnostics));
      return run.value.lottie;
    },
  };
}

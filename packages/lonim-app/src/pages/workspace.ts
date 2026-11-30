// The workspace of a local checkout, run in the browser: the "lonim" field of its package.json
// names the entry module (its default export lists the projects) and the kit (the module whose
// `theme` export styles the chrome). Each load bundles the kit and the entry module afresh from
// the checkout (bundle.ts), imports them, and runs the scenes on the engine in this page, like
// the CLI's runner does in Node.

import type { Capability } from "@beff/diy";

import * as Engine from "@beff/lonim";
import { diagnosticOf } from "@beff/lonim/diagnose";
import { estimateNarration, renderDiagnostic, scriptMarkdown, type Diagnostic, type Theme } from "@beff/lonim/text";
import type { Estimate } from "../narration.ts";
import { Parsers } from "../parsers.ts";
import { bundle, type Bundle, BundleError, type Esbuild, type ImportMap, resolvePackage, type Tree } from "./bundle.ts";
import type { LocalProject, WorkspaceLike } from "./videos.ts";

/** The folder the viewer opened: its files, and the subfolders of a folder. */
export interface CheckoutLike extends Tree {
  list(folder: string): Promise<string[]>;
}
export type CheckoutCapability = Capability<"checkout", CheckoutLike>;

/** Loads a bundle as a module: its exports; `url` is the URL its frames carry, so the stack
 * frames of its code map back through its source map. */
export interface ModulesLike {
  load(bundle: Bundle): Promise<{ url: string; exports: unknown }>;
}
export type ModulesCapability = Capability<"modules", ModulesLike>;

/** Frames per second of the Lottie files. */
const FPS = 15;
/** The name of section 0, the title card. */
const TITLE = "00-title";

/** The slug of a title or heading: lower-case words joined by `-` (as the CLI names projects). */
export function slugOf(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The text of a diagnostic thrown from a scene pass; frames map back to the checkout's files. */
export function failure(thrown: unknown, scene: string): string {
  const name = (file: string): string | undefined => (/^[a-z]+:/.test(file) ? undefined : file);
  return renderDiagnostic(diagnosticOf(thrown, scene, name));
}

const texts = (diagnostics: readonly Diagnostic[]): string => diagnostics.map((d) => renderDiagnostic(d)).join("\n");

const propertyOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** The projects of the checkout, run with `esbuild` and the engine module at `engineUrl`. */
export function localWorkspace(
  checkout: CheckoutLike,
  modules: ModulesLike,
  esbuild: Esbuild,
  engineUrl: string,
): WorkspaceLike {
  const bundled = async (entry: string, imports: ImportMap): Promise<unknown> => {
    try {
      return (await modules.load(await bundle(esbuild, checkout, entry, imports))).exports;
    } catch (error) {
      if (error instanceof BundleError) throw error;
      throw new Error(failure(error, entry), { cause: error });
    }
  };
  return {
    projects: async () => {
      const text = await checkout.read("package.json");
      if (text === null) throw new Error("the folder you opened has no package.json: open a lonim workspace");
      const config = Parsers.PackageJson.parse(JSON.parse(text)).lonim;
      if (!config) throw new Error(`its package.json has no "lonim" field: open a lonim workspace`);
      // The kit first: the entry's modules import it by name.
      const kitFile = await resolvePackage(checkout, (folder) => checkout.list(folder), config.theme);
      const kit = await modules.load(await bundle(esbuild, checkout, kitFile, { "@beff/lonim": engineUrl }));
      const theme = propertyOf(kit.exports, "theme");
      if (!Parsers.Theme.validate(theme)) throw new Error(`${config.theme} has no \`theme\` export`);
      const list = propertyOf(
        await bundled(config.entry.replace(/^\.\//, ""), { "@beff/lonim": engineUrl, [config.theme]: kit.url }),
        "default",
      );
      if (!Array.isArray(list)) throw new Error(`${config.entry} has no default export that lists the projects`);
      return list.map((definition: unknown, i): LocalProject => {
        if (!Engine.isProjectDefinition(definition)) {
          throw new Error(`item ${String(i)} of the default export of ${config.entry} is not made by defineProject`);
        }
        return project(definition, theme);
      });
    },
  };
}

/** One project, run on the engine. */
function project(definition: Engine.ProjectDefinition, theme: Theme): LocalProject {
  const scenes = definition.sections;
  const names = [TITLE, ...scenes.map((s, i) => `${String(i + 1).padStart(2, "0")}-${slugOf(s.chapter.heading)}`)];
  const count = scenes.length + 1;
  const sceneOf = (index: number): Engine.SceneDefinition => {
    const scene = scenes[index - 1];
    if (!scene) throw new Error(`${definition.title} has no section ${String(index)}`);
    return scene;
  };
  const textOf = (index: number): Engine.SceneRun["text"] => {
    const scene = sceneOf(index);
    let run: Engine.SceneRun;
    try {
      run = Engine.runScene(scene, { kind: "text", theme, section: index, count }, scene.place.file);
    } catch (error) {
      throw new Error(failure(error, scene.place.file), { cause: error });
    }
    const errors = run.diagnostics.filter((d) => d.severity === "error");
    if (errors.length) throw new Error(texts(errors));
    return run.text;
  };
  return {
    slug: slugOf(definition.title),
    title: definition.title,
    sections: count,
    script: (): Estimate => {
      const markdown = scriptMarkdown(
        definition.title,
        scenes.map((_, i) => textOf(i + 1)),
        false,
      );
      const readings = Object.keys(definition.readings).length ? JSON.stringify(definition.readings) : undefined;
      return Parsers.Estimate.parse(JSON.parse(estimateNarration(markdown, readings)));
    },
    render: (index, metaJson) => {
      const name = names[index] ?? "";
      let run: Engine.SceneRun;
      if (index === 0) {
        run = Engine.runTitle(metaJson, theme, name, FPS, false);
      } else {
        const scene = sceneOf(index);
        const text = textOf(index);
        try {
          run = Engine.runScene(
            scene,
            { kind: "render", theme, metaJson, section: index, name, fps: FPS, lint: false, text },
            scene.place.file,
          );
        } catch (error) {
          throw new Error(failure(error, scene.place.file), { cause: error });
        }
      }
      const errors = run.diagnostics.filter((d) => d.severity === "error");
      if (errors.length) throw new Error(`section ${String(index)} (${name}) failed to build:\n${texts(errors)}`);
      return run.lottie;
    },
  };
}

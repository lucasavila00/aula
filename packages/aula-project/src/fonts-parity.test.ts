// The fonts of a project reach every text, in the web app, in `aula export` and in `aula check`
// (#886). `examples/project-fonts` gives a family to each role of its theme (body, heading and
// mono), and its chapters have each kind of text of the engine: `m.Text`, `m.MarkupText`,
// `m.Paragraph`, numbers, `m.Code`, a table, a number line, the title card, the chapter cards and
// the docked heading.
//
// - No text may reach a built-in face: the font resolver counts each built-in face that it gives
//   (`builtinFaceUses`), and the count must not move while the project is read, checked and
//   drawn on both paths.
// - The web app reads the files that the engine asks for (`Host.media`) as bytes, and runs the
//   chapter again until it has them (the build worker, `packages/aula-app/src/build/host.ts`).
//   `aula export` reads them from the file system. Both must draw the same scene, bit for bit.
// - The same project with no fonts draws other glyphs: the scenes come from the font files.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { checkChapter, checkFonts, type ProjectDefinition, renderChapter } from "@beff/aula-core";
import { builtinFaceUses, type Host, type MediaSource, v8Frames } from "@beff/aula-core/run";
import { estimateNarration, type Narration, narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { texts } from "./chapters.ts";
import { type FsCapability, host, loadProject } from "./node.ts";
import { localProject, workspaceHost } from "./workspace.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

/** The scene of each chapter of `project` on the web app's path: the files that a run asks for
 * are fetched, then the run goes again. Also the font files that it fetched. */
function webScenes(project: ProjectDefinition, narrations: readonly Narration[]) {
  const fetched = new Map<string, Uint8Array>();
  const asked = new Set<string>();
  const media = (file: string): MediaSource | undefined => {
    asked.add(file);
    const bytes = fetched.get(file);
    return bytes === undefined ? undefined : { size: bytes.length, read: () => bytes };
  };
  const read = <T>(run: () => T): T => {
    for (;;) {
      const before = asked.size;
      const result = run();
      const missing = [...asked].filter((file) => !fetched.has(file));
      if (missing.length === 0 && asked.size === before) return result;
      for (const file of missing) fetched.set(file, new Uint8Array(readFileSync(path.resolve(ROOT, file))));
    }
  };
  const web = localProject("fonts", "", undefined, project, workspaceHost(v8Frames, media));
  read(() => web.script());
  const scenes = narrations.map((narration, index) => {
    const drawn = read(() => web.render(index, narration));
    if (drawn._tag === "Left") throw new Error(drawn.left.map((d) => d.message).join("\n"));
    expect(drawn.right.warnings, `chapter ${String(index)}`).toEqual([]);
    return drawn.right.scene;
  });
  const fonts = [...fetched.keys()].filter((file) => /\.(ttf|woff2)$/.test(file)).map((file) => path.basename(file));
  return { scenes, fonts: fonts.toSorted() };
}

/** The scene of each chapter of `project` on `aula export`'s path. */
function exportScenes(project: ProjectDefinition, disk: Host, narrations: readonly Narration[]): Uint8Array[] {
  return narrations.map((narration, index) => {
    const drawn = renderChapter(project, index, { host: disk, narration });
    if (drawn.value === undefined) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
    return new Uint8Array(drawn.value.scene);
  });
}

test(
  "examples/project-fonts: every text uses the project fonts, in aula check, the web app and aula export",
  { timeout: 120_000 },
  async () => {
    const project = await loadProject(
      capabilities,
      (url) => import(url),
      ROOT,
      path.join(ROOT, "examples/project-fonts"),
    );
    const disk = host(capabilities, ROOT);
    const before = builtinFaceUses();

    // aula check: the fonts, then each chapter (0 is the title card).
    expect(checkFonts(project, { host: disk })).toEqual([]);
    for (let index = 0; index <= project.chapters.length; index++) {
      const checked = checkChapter(project, index, { host: disk });
      expect(checked.diagnostics, `chapter ${String(index)}`).toEqual([]);
    }
    const narrations = narrationScript(project, texts(project, disk)).map((cues) => estimateNarration(cues));
    const exported = exportScenes(project, disk, narrations);
    // The web app runs a chapter before it has the font files too: those runs are errors, and
    // reach no built-in face either.
    const web = webScenes(project, narrations);
    // No text reached a built-in face.
    expect(builtinFaceUses() - before).toBe(0);

    expect(web.fonts).toEqual([
      "NotoSansMono-Regular.ttf",
      "NotoSerif-Bold.ttf",
      "NotoSerif-Italic.woff2",
      "NotoSerif-Regular.ttf",
    ]);
    // The same bytes: the same glyphs in both.
    expect(web.scenes).toEqual(exported);

    // With no fonts (no file, no theme font), the same chapters draw other glyphs, the title card
    // and the plain texts too.
    if (project.theme === undefined) throw new Error("the example gives a theme");
    const { headingFont, bodyFont, monoFont, ...colours } = project.theme;
    expect([headingFont, bodyFont, monoFont]).toEqual(["Noto Serif", "Noto Serif", "Noto Sans Mono"]);
    const builtIn: ProjectDefinition = { ...project, fonts: [], theme: colours };
    const plain = exportScenes(builtIn, disk, narrations);
    exported.forEach((scene, index) => expect(plain[index], `chapter ${String(index)}`).not.toEqual(scene));
    expect(builtinFaceUses() - before).toBeGreaterThan(0);
  },
);

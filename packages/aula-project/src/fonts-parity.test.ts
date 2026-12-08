// The fonts of a project reach every text, in `aula check`, in `aula export` and in the web app
// (#886). `examples/project-fonts` gives a family to each role of its theme (body, heading and
// mono). Its chapters have each kind of text of the engine (`everyKind` of `every-text.ts`), the
// title card, the chapter cards and the docked heading.
//
// - `aula check` gives no problem for the fonts and for each chapter.
// - No text reaches a built-in face. The test makes each kind of text three times: with the
//   project fonts, with no fonts (the built-in faces), and with a third font. A glyph shape that
//   the no-font run has and the third run does not have is a glyph of a built-in face: lines,
//   ticks, bars and math glyphs are the same in each run. No such shape may be in the project run.
// - The same project with no fonts draws other scenes: the scenes come from the font files.
//
// The web app reads the font files as bytes, and runs a chapter again until it has them. The test
// of that path (the same scenes as `aula export`) is packages/aula-app/src/build/fonts.test.ts.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { checkChapter, checkFonts, type Mobject, type ProjectDefinition, renderChapter } from "@beff/aula-core";
import { type Host, loadTex, withProjectFonts } from "@beff/aula-core/run";
import { estimateNarration, type Narration, narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { texts } from "./chapters.ts";
import { type FsCapability, host, loadProject } from "./node.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const EXAMPLE = path.join(ROOT, "examples/project-fonts");
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

/** The scene of each chapter of `project` on `aula export`'s path. */
function exportScenes(project: ProjectDefinition, disk: Host, narrations: readonly Narration[]): Uint8Array[] {
  return narrations.map((narration, index) => {
    const drawn = renderChapter(project, index, { host: disk, narration });
    if (drawn.value === undefined) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
    return new Uint8Array(drawn.value.scene);
  });
}

/** The shape of each leaf of `mobject` that has points: its points from its first point, rounded.
 * The same glyph at another place has the same shape. */
function shapes(mobject: Mobject): Set<string> {
  const round = (x: number): number => Math.round(x * 1000) / 1000 + 0;
  const found = new Set<string>();
  for (const leaf of mobject.familyMembersWithPoints()) {
    const points = leaf.getPoints();
    const first = points[0];
    if (first === undefined) continue;
    found.add(JSON.stringify(points.map((p) => p.map((x, i) => round(x - (first[i] ?? 0))))));
  }
  return found;
}

/** The glyph shapes of each kind of text of `everyKind`, made with the fonts of `project`. A
 * text keeps the fonts that were set when it was made, so the objects are made and read in the
 * same run. */
function kindShapes(
  project: ProjectDefinition,
  disk: Host,
  everyKind: () => Record<string, Mobject>,
): Map<string, Set<string>> {
  return withProjectFonts(project, disk, () => {
    const made = Object.entries(everyKind());
    return new Map(made.map(([kind, mobject]) => [kind, shapes(mobject)]));
  });
}

test(
  "examples/project-fonts: aula check passes, and with no fonts each chapter draws another scene",
  { timeout: 120_000 },
  async () => {
    const project = await loadProject(capabilities, (url) => import(url), ROOT, EXAMPLE);
    const disk = host(capabilities, ROOT);

    // aula check: the fonts, then each chapter (0 is the title card).
    expect(checkFonts(project, { host: disk })).toEqual([]);
    for (let index = 0; index <= project.chapters.length; index++) {
      const checked = checkChapter(project, index, { host: disk });
      expect(checked.diagnostics, `chapter ${String(index)}`).toEqual([]);
    }

    // With no fonts (no file, no theme font), the same chapters draw other glyphs: the title
    // card and the plain texts too.
    if (project.theme === undefined) throw new Error("the example gives a theme");
    const { headingFont, bodyFont, monoFont, ...colours } = project.theme;
    expect([headingFont, bodyFont, monoFont]).toEqual(["Noto Serif", "Noto Serif", "Noto Sans Mono"]);
    const narrations = narrationScript(project, texts(project, disk)).map((cues) => estimateNarration(cues));
    const exported = exportScenes(project, disk, narrations);
    const builtIn: ProjectDefinition = { ...project, fonts: [], theme: colours };
    const plain = exportScenes(builtIn, disk, narrations);
    exported.forEach((scene, index) => expect(plain[index], `chapter ${String(index)}`).not.toEqual(scene));
  },
);

test("examples/project-fonts: no kind of text has a glyph of a built-in face", { timeout: 120_000 }, async () => {
  const project = await loadProject(capabilities, (url) => import(url), ROOT, EXAMPLE);
  const disk = host(capabilities, ROOT);
  const module: unknown = await import(path.join(EXAMPLE, "every-text.ts"));
  const everyKind = Reflect.get(module as object, "everyKind") as () => Record<string, Mobject>;
  await loadTex();
  if (project.theme === undefined) throw new Error("the example gives a theme");
  const { headingFont: _heading, bodyFont: _body, monoFont: _mono, ...colours } = project.theme;

  // The third font: Noto Sans Mono for each role and each face. Its glyphs are not the glyphs of
  // a built-in face.
  const mono = "fonts/NotoSansMono-Regular.ttf";
  const third: ProjectDefinition = {
    ...project,
    fonts: [
      { family: "Third", path: mono },
      { family: "Third", weight: 700, path: mono },
      { family: "Third", style: "italic", path: mono },
    ],
    theme: { ...colours, headingFont: "Third", bodyFont: "Third", monoFont: "Third" },
  };
  expect(checkFonts(third, { host: disk })).toEqual([]);

  const own = kindShapes(project, disk, everyKind);
  const builtIn = kindShapes({ ...project, fonts: [], theme: colours }, disk, everyKind);
  const other = kindShapes(third, disk, everyKind);
  expect([...own.keys()]).toEqual([...builtIn.keys()]);

  for (const [kind, shapesWithFonts] of own) {
    const plain = builtIn.get(kind) ?? new Set<string>();
    const thirdShapes = other.get(kind) ?? new Set<string>();
    // The glyphs of a built-in face in this kind: in the no-font run, not in the third run.
    const faceGlyphs = [...plain].filter((shape) => !thirdShapes.has(shape));
    expect(faceGlyphs.length, `${kind}: the no-font run has glyphs of a built-in face`).toBeGreaterThan(0);
    const leaked = faceGlyphs.filter((shape) => shapesWithFonts.has(shape));
    expect(leaked.length, `${kind}: glyphs of a built-in face with the project fonts`).toBe(0);
    expect([...shapesWithFonts].toSorted(), `${kind}: the same shapes as with no fonts`).not.toEqual(
      [...plain].toSorted(),
    );
  }
});

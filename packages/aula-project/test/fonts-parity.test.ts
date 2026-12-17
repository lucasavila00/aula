// The fonts of a project reach every text, in `aula check`, in `aula export` and in the web app
// (#886). `fixtures/video-fonts` gives a family to each role of its theme (body, heading and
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
// of that path (the same scenes as `aula export`) is packages/aula-player/test/build/fonts.test.ts.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { checkChapter, checkFonts, m, type ResolvedVideo, renderChapter, withProjectFonts, videoRun } from "@beff/aula";
import {
  estimateNarration,
  fileAsset,
  getG2pMemoized,
  type Host,
  type Narration,
  narrationScript,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import { expect, test } from "vitest";

import { texts } from "aula-video";
import type { FsCapability } from "aula-voice/node";
import { host, loadVideo } from "../src/node.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURE = path.join(ROOT, "fixtures/video-fonts");
const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** `project` with the fields of `picture` in the picture of its theme. */
const withPicture = (project: ResolvedVideo, picture: Partial<ResolvedVideo["theme"]["picture"]>): ResolvedVideo => ({
  ...project,
  theme: { ...project.theme, picture: { ...project.theme.picture, ...picture } },
});

/** The fields of the fonts of `m.theme`: no file, and the built-in family of each role. */
const BUILT_IN = {
  fonts: [],
  headingFont: m.theme.picture.headingFont,
  bodyFont: m.theme.picture.bodyFont,
  monoFont: m.theme.picture.monoFont,
};

/** The scene of each chapter of `project` on `aula export`'s path. */
function exportScenes(project: ResolvedVideo, disk: Host, narrations: readonly Narration[]): Uint8Array[] {
  return narrations.map((narration, index) => {
    const drawn = renderChapter(project, index, { host: disk, narration });
    if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
    return new Uint8Array(drawn.value.scene);
  });
}

/** The shape of a leaf: its points from its first point, as one list of numbers. The same glyph
 * at another place has the same shape, within the error of the floats. */
type Shape = number[];

/** The shapes of the leaves of `mobject` that have points. */
function shapes(mobject: m.Mobject): Shape[] {
  const found: Shape[] = [];
  for (const leaf of mobject.familyMembersWithPoints()) {
    const points = leaf.getPoints();
    const first = points[0];
    if (first == null) continue;
    found.push(points.flatMap((p) => p.map((x, i) => x - (first[i] ?? 0))));
  }
  return found;
}

/** True when `a` and `b` are the same shape: the same number of points, each point within
 * 0.001. Two faces give glyphs that are much farther apart. */
const same = (a: Shape, b: Shape): boolean =>
  a.length === b.length && a.every((x, i) => Math.abs(x - (b[i] ?? Number.NaN)) <= 1e-3);

/** True when `list` has the shape `shape`. */
const has = (list: readonly Shape[], shape: Shape): boolean => list.some((other) => same(other, shape));

/** The glyph shapes of each kind of text of `everyKind`, made with the fonts of `project`. A
 * text keeps the fonts that were set when it was made, so the objects are made and read in the
 * same run. */
function kindShapes(
  project: ResolvedVideo,
  disk: Host,
  everyKind: () => Record<string, m.Mobject>,
): Map<string, Shape[]> {
  return withProjectFonts(project, disk, () => {
    const made = Object.entries(everyKind());
    return new Map(made.map(([kind, mobject]) => [kind, shapes(mobject)]));
  });
}

/** The `everyKind` of the example's `every-text.ts`, checked: a function that gives an object of
 * engine objects. The example is userspace, so this package reads it at run time. */
async function loadEveryKind(): Promise<() => Record<string, m.Mobject>> {
  const module: unknown = await import(path.join(FIXTURE, "every-text.ts"));
  const make: unknown = typeof module === "object" && module != null ? Reflect.get(module, "everyKind") : undefined;
  if (typeof make !== "function") throw new Error("every-text.ts exports no everyKind function");
  return () => {
    const made: unknown = Reflect.apply(make, undefined, []);
    if (typeof made !== "object" || made == null) throw new Error("everyKind gives no object");
    const kinds: Record<string, m.Mobject> = {};
    for (const [kind, mobject] of Object.entries(made)) {
      if (!(mobject instanceof m.Mobject)) throw new Error(`everyKind: ${kind} is not an engine object`);
      kinds[kind] = mobject;
    }
    return kinds;
  };
}

test(
  "fixtures/video-fonts: aula check passes, and with no fonts each chapter draws another scene",
  { timeout: 120_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    const project = await loadVideo(
      capabilities,
      (url) => import(url),
      ROOT,
      path.dirname(FIXTURE),
      [],
      undefined,
      path.basename(FIXTURE),
    );
    const disk = host(capabilities, engine, ROOT, []);

    // aula check: the fonts, then each chapter (0 is the title card).
    expect(checkFonts(project, { host: disk })).toEqual([]);
    for (let index = 0; index <= project.chapters.length; index++) {
      const checked = checkChapter(project, index, { host: disk });
      expect(checked.diagnostics, `chapter ${String(index)}`).toEqual([]);
    }

    // With no fonts (no file, no theme font), the same chapters draw other glyphs: the title
    // card and the plain texts too.
    const { headingFont, bodyFont, monoFont } = project.theme.picture;
    expect([headingFont, bodyFont, monoFont]).toEqual(["Noto Serif", "Noto Serif", "Noto Sans Mono"]);
    const narrations = narrationScript(engine, project, texts(project, disk)).map((cues) =>
      estimateNarration(engine, cues, project.language),
    );
    const exported = exportScenes(project, disk, narrations);
    const builtIn = withPicture(project, BUILT_IN);
    const plain = exportScenes(builtIn, disk, narrations);
    exported.forEach((scene, index) => expect(plain[index], `chapter ${String(index)}`).not.toEqual(scene));
  },
);

test("fixtures/video-fonts: no kind of text has a glyph of a built-in face", { timeout: 120_000 }, async () => {
  await using opened = await videoRun(await nodeEngine());
  const project = await loadVideo(
    capabilities,
    (url) => import(url),
    ROOT,
    path.dirname(FIXTURE),
    [],
    undefined,
    path.basename(FIXTURE),
  );
  const disk = host(capabilities, engine, ROOT, []);
  const everyKind = await loadEveryKind();

  // The third font: Noto Sans Mono for each role and each face. Its glyphs are not the glyphs of
  // a built-in face.
  // The asset of the file, as its import gives it.
  const mono = fileAsset(path.join(FIXTURE, "fonts/NotoSansMono-Regular.ttf"));
  const third = withPicture(project, {
    fonts: [
      { family: "Third", file: mono },
      { family: "Third", weight: 700, file: mono },
      { family: "Third", style: "italic", file: mono },
    ],
    headingFont: "Third",
    bodyFont: "Third",
    monoFont: "Third",
  });
  expect(checkFonts(third, { host: disk })).toEqual([]);

  const own = kindShapes(project, disk, everyKind);
  const builtIn = kindShapes(withPicture(project, BUILT_IN), disk, everyKind);
  const other = kindShapes(third, disk, everyKind);
  expect([...own.keys()]).toEqual([...builtIn.keys()]);

  for (const [kind, shapesWithFonts] of own) {
    const plain = builtIn.get(kind) ?? [];
    const thirdShapes = other.get(kind) ?? [];
    // The glyphs of a built-in face in this kind: in the no-font run, not in the third run.
    const faceGlyphs = plain.filter((shape) => !has(thirdShapes, shape));
    expect(faceGlyphs.length, `${kind}: the no-font run has glyphs of a built-in face`).toBeGreaterThan(0);
    const leaked = faceGlyphs.filter((shape) => has(shapesWithFonts, shape));
    expect(leaked.length, `${kind}: glyphs of a built-in face with the project fonts`).toBe(0);
    // The project fonts draw shapes that the built-in faces do not draw.
    const fromFiles = shapesWithFonts.filter((shape) => !has(plain, shape));
    expect(fromFiles.length, `${kind}: shapes of the project fonts`).toBeGreaterThan(0);
  }
});

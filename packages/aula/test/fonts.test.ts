// Fonts: the font files of a theme (`theme.picture.fonts`), the `font` option of `m.Text` and
// the theme's `headingFont`, `bodyFont` and `monoFont`. The font files are the subsets of Noto Serif in
// `fixtures/video-fonts/fonts/` (SIL OFL, `OFL.txt` beside them).
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { estimateNarration, fileAsset, type Host, narrationScript, stackFrames } from "aula-engine";
import {
  checkChapter,
  checkFonts,
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  type FontFile,
  type ResolvedVideo,
  type TimelineItem,
  type Rule,
  type ThemePart,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import type { Mobject } from "../src/engine.ts";
import { withProjectFonts } from "../src/chapter-run.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const FONTS = new URL("../../../fixtures/video-fonts/fonts/", import.meta.url);
const fontFile = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, FONTS)));

const theme: ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

/** The files of the host, by their names. */
const files = new Map<string, Uint8Array>([
  ["fonts/serif.ttf", fontFile("NotoSerif-Regular.ttf")],
  ["fonts/serif-bold.ttf", fontFile("NotoSerif-Bold.ttf")],
  ["fonts/serif-italic.ttf", fontFile("NotoSerif-Italic.ttf")],
  ["fonts/mono.ttf", fontFile("NotoSansMono-Regular.ttf")],
  ["fonts/notes.txt", new TextEncoder().encode("not a font")],
]);

const host: Host = {
  frames: (thrown: Error) => stackFrames(tested, thrown),
  // A frame's file is an absolute path; a file of `files` keeps its name.
  name: (file) => (file.startsWith("/") ? path.basename(file) : file),
  exists: () => true,
  media: (file) => {
    if (file.endsWith("fonts/big.ttf"))
      return {
        size: 10.5 * 1024 * 1024,
        read: () => {
          throw new Error("the host read a font that is too large");
        },
      };
    const found = [...files].find(([name]) => file === name || file.endsWith(`/${name}`));
    return found == null ? undefined : { size: found[1].length, read: () => found[1] };
  },
};

const SERIF: FontFile[] = [
  { family: "Serif", file: fileAsset("fonts/serif.ttf") },
  { family: "Serif", weight: m.BOLD, file: fileAsset("fonts/serif-bold.ttf") },
  { family: "Serif", style: "italic", file: fileAsset("fonts/serif-italic.ttf") },
];

/** A one-chapter project whose timeline run `make` (with the project fonts set) and show what it
 * returns. */
async function project(make: () => Mobject, fonts: readonly FontFile[], projectTheme: ThemePart) {
  const timeline = (): TimelineItem[] => {
    const shown = make();
    return [
      paragraph({}, {}),
      say`A text shows.`,
      show`the text fades in``25%`((s) => {
        s.play(m.FadeIn(shown));
      }),
    ];
  };
  const chapter = AulaChapter({ id: "fonts", heading: say`Fonts`, metaphor: "a page", camera: "off", timeline });
  return await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "fonts",
      music: false,
      title: say`Fonts`,
      theme: { ...projectTheme, picture: { ...projectTheme.picture, fonts } },
      chapters: [lazy(chapter)],
    }),
  );
}

/** What `aula check` says of chapter 1 of `p`, as `severity code: message`. */
function check(p: ResolvedVideo): string[] {
  return checkChapter(p, 1, { host }).diagnostics.map((d) => `${d.severity} ${d.code ?? ""}: ${d.message}`);
}

/** The width of each glyph, in thousandths of a unit. */
const widths = (t: Mobject): number[] => t.submobjects.map((g) => Math.round(g.width * 1000));

/** What the tests read of a text: the engine frees the text when its run ends. */
interface Measured {
  readonly width: number;
  readonly glyphs: number;
  readonly widths: number[];
}

/** The measures of a text. */
const measure = (t: Mobject): Measured => ({ width: t.width, glyphs: t.submobjects.length, widths: widths(t) });

/** The measures of the text that `make` gives while the chapter runs, read in the run. */
async function made(make: () => Mobject, fonts: readonly FontFile[]): Promise<Measured> {
  let measured: Measured | undefined | null;
  const found = check(
    await project(
      () => {
        const text = make();
        measured = measure(text);
        return text;
      },
      fonts,
      theme,
    ),
  );
  expect(found.filter((d) => d.startsWith("error"))).toEqual([]);
  if (measured == null) throw new Error("the timeline did not run");
  return measured;
}

/** The distance from the left of the first glyph to the left of the last one. */
const span = (t: Mobject): number => (t.submobjects.at(-1)?.getLeft()[0] ?? 0) - (t.submobjects[0]?.getLeft()[0] ?? 0);

/** The `span` of texts in `family` whose first and last glyph are "i", with three of one other
 * character between them. */
const spans = (family?: string | null | undefined): number[] =>
  ["i", "W", "m", "."].map((c) => span(m.Text(`i${c.repeat(3)}i`, { font: family, fontSize: 48 })));

/** The bytes of the scene of chapter 1 of a project with the theme `t`. */
async function scene(t: ThemePart): Promise<Uint8Array> {
  const p = await project(() => m.Text("Hamburg"), SERIF, t);
  const read = readChapter(p, 1, { host });
  if (read.value == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(tested, narrationScript(tested, p, [read.value])[1] ?? [], "en");
  const run = renderChapter(p, 1, { voice: "aula/george", host, narration });
  if (run.value == null) throw new Error(run.diagnostics.map((d) => d.message).join("\n"));
  return new Uint8Array(run.value.scene);
}

/** The messages of `checkFonts` for a project with `fonts` and the theme `t`. */
const problems = async (fonts: readonly FontFile[], t: ThemePart): Promise<string[]> =>
  checkFonts(await project(() => m.Text("x"), fonts, t), { host }).map((d) => d.message);

describe("the font of a text", () => {
  test("the same text in two fonts has other glyphs", async () => {
    await using _run = await videoRun(await pageEngine());
    const house = await made(() => m.Text("Hamburg", { fontSize: 48 }), SERIF);
    const serif = await made(() => m.Text("Hamburg", { font: "Serif", fontSize: 48 }), SERIF);
    expect(serif.glyphs).toBe(house.glyphs);
    expect(Math.abs(serif.width - house.width)).toBeGreaterThan(0.05);
    // The weights and the italic face are other faces of the family.
    const bold = await made(() => m.Text("Hamburg", { font: "serif", weight: 700, fontSize: 48 }), SERIF);
    const italic = await made(() => m.Text("Hamburg", { font: "Serif", slant: m.ITALIC, fontSize: 48 }), SERIF);
    expect(bold.width).toBeGreaterThan(serif.width);
    // The italic face draws other letters: the width of each glyph changes.
    expect(italic.widths).not.toEqual(serif.widths);
  });

  test("a Monospace text gives each glyph the same advance", async () => {
    await using _run = await videoRun(await pageEngine());
    const mono = spans("Monospace");
    for (const s of mono) expect(s).toBeCloseTo(mono[0] ?? 0, 9);
    const house = spans(undefined);
    expect(Math.max(...house) - Math.min(...house)).toBeGreaterThan(0.5);
  });

  test("a family or a weight that has no file is an error at the call", async () => {
    await using _run = await videoRun(await pageEngine());
    expect(check(await project(() => m.Text("Brand", { font: "Poppins" }), SERIF, theme))).toEqual([
      'error unknown-font: video fonts, chapter 1: Text: no font family "Poppins"',
    ]);
    expect(check(await project(() => m.Text("Brand", { font: "Serif", weight: m.MEDIUM }), SERIF, theme))).toEqual([
      'error missing-font-weight: video fonts, chapter 1: Text: the font family "Serif" has no face of weight 500 (upright: 400, 700; italic: 400)',
    ]);
    expect(check(await project(() => m.Text("Brand", { font: "Monospace", weight: m.BOLD }), SERIF, theme))).toEqual([
      'error missing-font-weight: video fonts, chapter 1: Text: the font family "JetBrains Mono" has no face of weight 700 (upright: 400; italic: none)',
    ]);
    expect(() => m.Text("Brand", { weight: "HEAVIEST" })).toThrow('the weight "HEAVIEST" is not a Pango weight');
  });

  test("the project fonts are known only while a chapter of the project runs", async () => {
    await using _opened = await videoRun(await pageEngine());
    await made(() => m.Text("Brand", { font: "Serif" }), SERIF);
    // Outside the run, the family is unknown: the engine refuses the text.
    expect(() => m.Text("Brand", { font: "Serif" })).toThrow('Text: no font family "Serif"');
  });

  test("after an error in a run, the project fonts are not known", async () => {
    await using _run = await videoRun(await pageEngine());
    const p = await project(() => m.Text("x"), SERIF, theme);
    expect(() =>
      withProjectFonts(p, host, () => {
        throw new Error("the run stops");
      }),
    ).toThrow("the run stops");
    expect(() => m.Text("Brand", { font: "Serif" })).toThrow('Text: no font family "Serif"');
  });

  test("aula check measures a text in its own font", async () => {
    await using _run = await videoRun(await pageEngine());
    // A line of 60 "i" fits in the safe area in the house font, and not in Monospace at the same
    // size: the facts of the stage that the rules read have the glyphs of the font.
    const line = "i".repeat(60);
    const width = async (family?: string | null | undefined): Promise<number> => {
      const seen: number[] = [];
      const measured: Rule = {
        summary: "A text reports its width.",
        options: {},
        create: () => ({
          play(stage) {
            for (const t of stage.texts) if (t.text === line) seen.push(t.box.high[0] - t.box.low[0]);
          },
        }),
      };
      const p = await project(() => m.Text(line, { font: family, fontSize: 48 }), SERIF, theme);
      checkChapter({ ...p, theme: { ...p.theme, rules: { measured } } }, 1, { host });
      return Math.max(...seen);
    };
    const safe = m.FRAME_WIDTH - 2 * 0.27;
    expect(await width(undefined)).toBeLessThan(safe);
    expect(await width("Monospace")).toBeGreaterThan(safe);
  });
});

describe("the theme fonts", () => {
  const branded = { picture: { ...theme.picture, headingFont: "Serif", bodyFont: "Serif" } };

  test("the body font is the font of a text that gives none", async () => {
    await using _run = await videoRun(await pageEngine());
    const body = await made(() => m.Text("Hamburg"), SERIF);
    const p = await project(() => m.Text("Hamburg"), SERIF, branded);
    let width = 0;
    const withBody = await project(
      () => {
        const text = m.Text("Hamburg");
        width = text.width;
        return text;
      },
      SERIF,
      branded,
    );
    expect(check(withBody).filter((d) => d.startsWith("error"))).toEqual([]);
    expect(Math.abs(width - body.width)).toBeGreaterThan(0.05);
    expect(check(p).filter((d) => d.startsWith("error"))).toEqual([]);
  });

  test("the mono font draws m.Code and the name Monospace", async () => {
    await using _run = await videoRun(await pageEngine());
    const fonts = [...SERIF, { family: "Mono", file: fileAsset("fonts/mono.ttf") }];
    const shapes = async (t: ThemePart): Promise<number[][]> => {
      let sizes: number[][] = [];
      const p = await project(
        () => {
          const blocks = [m.Code({ codeString: "let x = 1;" }), m.Text("let x = 1;", { font: "Monospace" })];
          sizes = blocks.map((x) => [x.width, x.height]);
          return m.VGroup(...blocks);
        },
        fonts,
        t,
      );
      expect(check(p).filter((d) => d.startsWith("error"))).toEqual([]);
      return sizes;
    };
    const builtIn = await shapes(theme);
    const own = await shapes({ picture: { ...theme.picture, monoFont: "Mono" } });
    expect(own[0]).not.toEqual(builtIn[0]);
    expect(own[1]).not.toEqual(builtIn[1]);
  });

  test("the heading font draws the cards", async () => {
    await using _run = await videoRun(await pageEngine());
    const plain = await scene(theme);
    expect(await scene({ picture: { ...theme.picture, headingFont: "Serif" } })).not.toEqual(plain);
    // The same fonts give the same bytes on each run.
    expect(await scene({ picture: { ...theme.picture, headingFont: "Serif" } })).toEqual(
      await scene({ picture: { ...theme.picture, headingFont: "Serif" } }),
    );
  });
});

describe("aula check of the font files", () => {
  test("good files and theme fonts give no problem", async () => {
    await using _run = await videoRun(await pageEngine());
    expect(await problems(SERIF, { picture: { ...theme.picture, headingFont: "Serif", bodyFont: "serif" } })).toEqual(
      [],
    );
    expect(await problems([], { picture: { ...theme.picture, bodyFont: "Monospace" } })).toEqual([]);
  });

  test("a missing file, a file that is not a font, a file that is too large, two files for one face and a theme font with no file", async () => {
    await using _run = await videoRun(await pageEngine());
    expect(
      await problems(
        [
          { family: "Serif", file: fileAsset("fonts/missing.ttf") },
          { family: "Serif", file: fileAsset("fonts/notes.txt") },
          { family: "Serif", file: fileAsset("fonts/big.ttf") },
          { family: "Serif", file: fileAsset("fonts/serif.ttf") },
          { family: "Serif", weight: 400, file: fileAsset("fonts/serif.ttf") },
        ],
        { picture: { ...theme.picture, headingFont: "Serif", bodyFont: "Poppins" } },
      ),
    ).toEqual([
      'fonts: no file "fonts/missing.ttf"',
      'fonts: "fonts/notes.txt" is not a font: TTF or OTF',
      'fonts: "fonts/big.ttf" is 10.5 MB, and the limit is 10.0 MB',
      'fonts: "fonts/serif.ttf": "Serif" has two files for the weight 400: keep one',
      'fonts: bodyFont: no font family "Poppins"',
      'fonts: headingFont: the font family "Serif" has no face of weight 700 (upright: 400; italic: none); a file of it was left out: "fonts/missing.ttf" no file; "fonts/notes.txt" is not a font: TTF or OTF; "fonts/big.ttf" is 10.5 MB, and the limit is 10.0 MB',
    ]);
  });

  test("a list that is not one of fonts is an error of AulaVideo", async () => {
    await using _run = await videoRun(await pageEngine());
    await expect(project(() => m.Text("x"), [{ family: "", file: fileAsset("a.ttf") }], theme)).rejects.toThrow(
      "family must be a name",
    );
    await expect(
      project(() => m.Text("x"), [{ family: "A", file: fileAsset("a.ttf"), weight: 0 }], theme),
    ).rejects.toThrow("is not a Pango weight name or a whole number from 1 to 1000");
  });
});

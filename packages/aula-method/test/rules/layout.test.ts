// The layout rules of the method (#1392), on the stage of the order pass of `aula check`. They
// were the layout audit of the engine: the same findings, the same messages.
import { expect, test } from "vitest";

import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import { checkChapter, videoRun } from "@beff/aula/commands";

import { method } from "../../src/index.ts";
import { rules } from "../../src/rules/index.ts";
import fixtureChapter from "../fixture/fixture/chapter.ts";
import fixtureTheme from "../fixture/theme.ts";
import { resolvedVideo } from "@beff/aula/test";
import { pageEngine } from "aula-engine/test";

const theme: m.ThemePart = {
  rules,
  picture: { background: "#000000", heading: "#FFFFFF", accent: "#FFFF00", noticeColor: "#888888" },
};

/** The diagnostics of `aula check` on a chapter of one move that runs `move`, with the theme part
 * `picture` and the `rules`. */
async function diagnosticsOf(
  move: (s: m.Scene) => void,
  options: {
    picture?: m.ThemePart["picture"] | null | undefined;
    rules?: m.ThemePart["rules"] | null | undefined;
    ambientMotion?: "off" | "breathe" | "drift" | null | undefined;
  },
): Promise<ReturnType<typeof checkChapter>["diagnostics"]> {
  const chapter = AulaChapter({
    id: "layout",
    heading: say`Layout`,
    metaphor: "a sheet",
    ambientMotion: options.ambientMotion ?? "off",
    timeline: () => [paragraph({}, {}), say`A line ends there.`, show`the objects fade in``25%`(move)],
  });
  const project = await resolvedVideo({
    title: "Layout",
    theme: { ...theme, rules: options.rules ?? rules, picture: { ...theme.picture, ...options.picture } },
    chapters: [chapter],
  });
  return checkChapter(project, 1, {}).diagnostics.filter((d) => d.code !== "slide-empty");
}

/** The findings of `diagnosticsOf`: `severity code: message`. */
const findings = async (...args: Parameters<typeof diagnosticsOf>): Promise<string[]> =>
  (await diagnosticsOf(...args)).map((d) => `${d.severity} ${String(d.code)}: ${d.message}`);

/** The findings of one play that fades `objects` in. */
const shown = async (
  objects: () => m.Mobject[],
  options?: Parameters<typeof findings>[1] | null | undefined,
): Promise<string[]> =>
  await findings((s) => {
    s.play(...objects().map((o) => m.FadeIn(o)));
  }, options ?? {});

const label = (text: string, fontSize: number): m.Mobject => m.Text(text, { fontSize });

test("a clean frame has no finding", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await shown(() => [m.Rectangle({ width: 9, height: 4 }), label("label", 28)])).toEqual([]);
});

test("a tiny text and a text out of the safe area", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await shown(() => [
      m.Rectangle({ width: 9, height: 4 }),
      label("tiny", 10).moveTo([0, -1]),
      label("edge", 28).moveTo([7, -1.5]),
    ]),
  ).toEqual([
    'warning layout-tiny: tiny text (10): "tiny"',
    'warning layout-frame: out of the safe area: "edge" (x 6.58 to 7.42, y -1.67 to -1.33); move it 0.45 left',
  ]);
});

test("a missing glyph is an error; the phonetic letters of the house font are not", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await shown(() => [label("ʃˈɛlf ə→", 28).moveTo([0, 1]), label("ok 日本", 28).moveTo([0, -1])])).toEqual([
    'error layout-glyph: no glyph for "日本" (a box is drawn): "ok 日本"',
  ]);
});

test("two texts that overlap, and an arrow that crosses a text", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await shown(() => [
      m.Rectangle({ width: 9, height: 4 }),
      label("cash", 28).moveTo([0, 1]),
      label("debt", 28).moveTo([0.1, 1.05]),
      m.Arrow([-3, -1], [3, -1]),
      label("bonds", 28).moveTo([0, -1]),
    ]),
  ).toEqual([
    'warning layout-arrow: arrow crosses text: "bonds"',
    'warning layout-overlap: text overlap: "cash" / "debt"',
  ]);
});

/** An arrow near a text whose bottom is 0.035 above its shaft. */
const arrowNear = () => {
  const text = label("bonds", 28);
  return [m.Arrow([-3, -2], [3, -2]), text.moveTo([0, -2 + text.height / 2 + 0.035])];
};

/** The `layout-arrow` codes of the fixture chapter with the theme part `part`. */
async function arrowCodes(part: m.ThemePart): Promise<(string | null | undefined)[]> {
  return checkChapter(await resolvedVideo({ title: "Arrow", theme: part, chapters: [fixtureChapter] }), 1, {})
    .diagnostics.map((d) => d.code)
    .filter((code) => code === "layout-arrow");
}

test("the theme changes the margin of layout-arrow, and a fixture project sets it", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await shown(arrowNear)).toEqual([]);
  const sharp = m.mergeTheme(method, { rules: { "layout-arrow": ["warn", { margin: 0.05 }] } });
  expect(await shown(arrowNear, { rules: sharp.rules })).toEqual(['warning layout-arrow: arrow crosses text: "bonds"']);
  expect(await arrowCodes(method)).toEqual([]);
  expect(await arrowCodes(fixtureTheme)).toEqual(["layout-arrow"]);
});

test("each layout rule that reads what is on screen takes seenOpacity as an option", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await shown(() => [label("faint", 10).setOpacity(0.1)])).toEqual([]);
  const dim = m.mergeTheme(method, { rules: { "layout-tiny": ["warn", { seenOpacity: 0.05 }] } });
  expect(await shown(() => [label("faint", 10).setOpacity(0.1)], { rules: dim.rules })).toEqual([
    'warning layout-tiny: tiny text (10): "faint"',
  ]);
});

const box = () => m.Rectangle({ width: 3.2, height: 2.2 }).setFill(m.WHITE, { opacity: 0.45 }).moveTo([0, 0.6]);
const caption = (y: number) => label("601 bins · 20 Hz apart · 0–12 kHz", 28).moveTo([0, y]);
const touching = () => {
  const t = label("touch", 28);
  return t.moveTo([0, -0.5 - t.height / 2]);
};

test("a text that crosses the edge of a box warns; a text inside it, clear of it or touching it does not (#618)", async () => {
  await using _run = await videoRun(await pageEngine());
  const crossing = await shown(() => [box(), caption(-0.55)]);
  expect(crossing).toContain('warning layout-shape: text overlaps shape: "601 bins · 20 Hz apart · 0–12 kHz"');
  expect(
    (await shown(() => [box(), label("head", 32).moveTo([0, 0.6])])).filter((f) => f.includes("layout-shape")),
  ).toEqual([]);
  expect((await shown(() => [box(), caption(-0.85)])).filter((f) => f.includes("layout-shape"))).toEqual([]);
  expect((await shown(() => [box(), touching()])).filter((f) => f.includes("layout-shape"))).toEqual([]);
});

const block = () => m.Code({ codeString: "export default AulaChapter({\nf(x)" });

/** The overlaps of a code block and a label that `place` puts by it. */
const near = async (place: (code: m.Mobject) => m.Mobject) =>
  (
    await shown(() => {
      const code = block();
      return [code, place(code)];
    })
  ).filter((f) => f.includes("layout-overlap"));

test("a label in the empty space of a code line does not overlap it; a label on its characters does", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await near((code) => label("tag", 18).moveTo([code.getRight()[0] - 0.5, code.getBottom()[1] + 0.45]))).toEqual(
    [],
  );
  expect(
    await near((code) => label("over", 18).moveTo([code.getLeft()[0] + 0.8, code.getBottom()[1] + 0.45])),
  ).toHaveLength(1);
});

const dark = () => m.Text("dark", { fontSize: 28, color: m.BLACK });

test("the contrast of a text on its backdrop", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await shown(() => [dark()])).toEqual([
    'warning layout-contrast: low contrast: "dark" has 1.0:1 on its background',
  ]);
  expect(await shown(() => [label("pale", 28).setOpacity(0.3)])).toEqual([
    'warning layout-contrast: low contrast: "pale" has 2.5:1 on its background',
  ]);
  // Dark on a covering white box is 21:1; the same box at fill opacity 0.2 is not enough.
  expect(await shown(() => [m.Rectangle({ width: 4, height: 2 }).setFill(m.WHITE, { opacity: 1 }), dark()])).toEqual(
    [],
  );
  expect(await shown(() => [m.Rectangle({ width: 4, height: 2 }).setFill(m.WHITE, { opacity: 0.2 }), dark()])).toEqual([
    'warning layout-contrast: low contrast: "dark" has 1.7:1 on its background',
  ]);
  // A box with no fill does not change the backdrop.
  expect(await shown(() => [m.Rectangle({ width: 4, height: 2 }), dark()])).toEqual([
    'warning layout-contrast: low contrast: "dark" has 1.0:1 on its background',
  ]);
});

test("the hint of a low contrast has the minimum of the rule", async () => {
  await using _run = await videoRun(await pageEngine());
  const contrast = { ...rules["layout-contrast"], options: { minContrast: 7, seenOpacity: 0.2 } };
  const found = await diagnosticsOf(
    (s) => {
      s.play(m.FadeIn(m.Text("grey", { fontSize: 28, color: "#7A7A7A" })));
    },
    { rules: { "layout-contrast": contrast } },
  );
  expect(found.map((d) => [d.message, d.hint])).toEqual([
    [
      'low contrast: "grey" has 4.9:1 on its background',
      "use a colour with a contrast of 7:1 or more on its background; to dim a text, change its colour to a grey, not its opacity",
    ],
  ]);
});

test("a text whose box leaves is checked again", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await findings((s) => {
      const white = m.Rectangle({ width: 4, height: 2 }).setFill(m.WHITE, { opacity: 1 });
      s.play(m.FadeIn(white), m.FadeIn(m.Text("dark", { fontSize: 28, color: m.BLACK })));
      s.play(m.FadeOut(white));
    }, {}),
  ).toEqual(['warning layout-contrast: low contrast: "dark" has 1.0:1 on its background']);
});

test("a text that leaves in the move that shows it", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await findings((s) => {
      const note = label("cash", 28);
      s.play(m.FadeIn(note));
      s.play(m.FadeOut(note));
    }, {}),
  ).toEqual(['warning layout-brief: brief: "cash" leaves in the move that shows it']);
  // The text is quoted as written, with its spaces (#1400).
  expect(
    await findings((s) => {
      const note = label("cash note", 28);
      s.play(m.FadeIn(note));
      s.play(m.FadeOut(note));
    }, {}),
  ).toEqual(['warning layout-brief: brief: "cash note" leaves in the move that shows it']);
  // A number that counts is one text, quoted with the value it leaves with.
  expect(
    await findings((s) => {
      const count = m.DecimalNumber(1, { numDecimalPlaces: 0, fontSize: 48 });
      s.play(m.FadeIn(count));
      s.play(m.ChangeDecimalToValue(count, 9));
      s.play(m.FadeOut(count));
    }, {}),
  ).toEqual(['warning layout-brief: brief: "9" leaves in the move that shows it']);
});

test("a finding quotes a text as written, with its spaces (#1400)", async () => {
  await using _run = await videoRun(await pageEngine());
  const written = "rows never change; old rows stay";
  expect(await shown(() => [label(written, 28).moveTo([0, -2.5])])).toContain(
    `warning caption-overlap: in the caption band: "${written}" (x -2.90 to 2.90, y -2.67 to -2.33); move it 0.68 up`,
  );
  expect(await shown(() => [m.Text(written, { fontSize: 28, color: m.BLACK })])).toContain(
    `warning layout-contrast: low contrast: "${written}" has 1.0:1 on its background`,
  );
  expect(await shown(() => [box(), label(written, 28).moveTo([0, -0.55])])).toContain(
    `warning layout-shape: text overlaps shape: "${written}"`,
  );
});

test("two animations of one play that change one object; two members of one group are not one object", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    (
      await findings((s) => {
        const text = label("label", 28);
        const group = m.VGroup(m.Rectangle({ width: 2, height: 1 }), text);
        s.add(group);
        s.play(group.animate.scale(0.5), text.animate.setColor(m.WHITE));
        const [a, b] = [m.Square({ sideLength: 1 }), m.Square({ sideLength: 1 })];
        s.add(m.VGroup(a, b));
        s.play(a.animate.shift([0.5, 0]), m.FadeOut(b));
      }, {})
    ).filter((f) => f.includes("shared-object-play")),
  ).toEqual([
    "warning shared-object-play: animations 1 and 2 of this play change the same object: animation 2 wins for it, and the change of animation 1 is lost there",
  ]);
});

/** The edge of the safe area on the right, to 0.01 units: the frame less the margin of the
 * ambient motion. */
const safeRight = m.FRAME_WIDTH / 2 - 0.14;

/** A label whose right edge is `past` units past the right edge of the safe area, at height `y`. */
function atEdge(past: number, y: number): m.Mobject {
  const t = label("edge", 28);
  return t.moveTo([safeRight + past - t.width / 2, y]);
}

test("content out of the safe area is a finding with every ambient motion, which does not change the findings (#775)", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const ambientMotion of ["breathe", "drift", "off"] as const) {
    expect(await shown(() => [atEdge(0.02, 0)], { ambientMotion })).toEqual([
      'warning layout-frame: out of the safe area: "edge" (x 6.16 to 6.99, y -0.17 to 0.17); move it 0.02 left',
    ]);
    expect(await shown(() => [atEdge(-0.02, 0)], { ambientMotion })).toEqual([]);
    // A box past the edge, in the frame; a box out of the frame is not seen.
    expect(await shown(() => [m.Square({ sideLength: 1 }).moveTo([safeRight - 0.4, 0])], { ambientMotion })).toEqual([
      "warning layout-frame: out of the safe area: a Square (x 6.07 to 7.07, y -0.50 to 0.50); move it 0.10 left",
    ]);
    expect(await shown(() => [m.Square({ sideLength: 1 }).moveTo([9, 0])], { ambientMotion })).toEqual([]);
  }
});

const at = (bottom: number) => {
  const t = label("note", 28);
  return t.moveTo([0, bottom + t.height / 2]);
};

test("a text in the caption band; a shape there is no finding (#1356)", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await shown(() => [at(-2.02)])).toEqual([
    'warning caption-overlap: in the caption band: "note" (x -0.37 to 0.37, y -2.02 to -1.77); move it 0.03 up',
  ]);
  expect(await shown(() => [at(-1.98)])).toEqual([]);
  expect(await shown(() => [m.Rectangle({ width: 1, height: 1 }).moveTo([0, -2.4])])).toEqual([]);
  // Out of the safe area too: only layout-frame.
  expect(await shown(() => [atEdge(0.02, -2.5)])).toEqual([
    'warning layout-frame: out of the safe area: "edge" (x 6.16 to 6.99, y -2.67 to -2.33); move it 0.02 left and 0.68 up',
  ]);
});

const low = () => label("too low", 28).moveTo([3, -3.6]);

test("content in the reserved notice band, or nearer to it than the margin, is notice-overlap and not also caption-overlap, with or without a notice", async () => {
  await using _run = await videoRun(await pageEngine());
  const notice = { notice: "Confidential — do not share" };
  for (const picture of [undefined, notice]) {
    expect(await shown(() => [low()], { picture })).toEqual([
      'warning notice-overlap: in the notice band: "too low" (x 2.35 to 3.65, y -3.74 to -3.46); move it 1.74 up',
    ]);
    // toEdge and toCorner take the top of the band as the bottom edge: in the caption band, above
    // the notice band.
    expect(
      await shown(
        () => [
          label("example values", 28).toEdge(m.DOWN, { buff: 0.3 }),
          label("schematic", 28).toCorner(m.DR, { buff: 0.3 }),
        ],
        { picture },
      ),
    ).toEqual([
      'warning caption-overlap: in the caption band: "example values" (x -1.34 to 1.34, y -3.30 to -2.96); move it 1.31 up',
      'warning caption-overlap: in the caption band: "schematic" (x 5.10 to 6.81, y -3.30 to -3.02); move it 1.31 up',
    ]);
  }
});

/** The move at the end of the finding `found`, as a shift; null when it gives none. */
function printedMove(found: string): [number, number] | null | undefined {
  const move = /; move it (.*)$/.exec(found)?.[1];
  if (move == null) return null;
  const by = (word: string) => Number(new RegExp(`([\\d.]+) ${word}`).exec(move)?.[1] ?? 0);
  return [by("right") - by("left"), by("up") - by("down")];
}

/** An object with its left side at `x`, or its right side when `x` is above 0, and its bottom at
 * `y`, or its top when `y` is above 0. */
const put = (o: m.Mobject, x: number, y: number): m.Mobject =>
  o.moveTo([x - (Math.sign(x) * o.width) / 2, y - (Math.sign(y) * o.height) / 2]);

const note = () => label("note", 28);
const dot = m.Dot;

test.each<[what: string, words: string, move: RegExp, object: () => m.Mobject]>([
  ["past the right edge", "out of the safe area", /^[\d.]+ left$/, () => put(dot(), 7.0437, 1)],
  ["past the left edge", "out of the safe area", /^[\d.]+ right$/, () => put(dot(), -7.0437, 1)],
  ["past the top edge", "out of the safe area", /^[\d.]+ down$/, () => put(dot(), 3, 3.9871)],
  [
    "at the top right corner",
    "out of the safe area",
    /^[\d.]+ left and [\d.]+ down$/,
    () => put(note(), 7.0437, 3.9871),
  ],
  ["a shape in the notice band", "in the notice band", /^[\d.]+ up$/, () => put(dot(), 3, -3.5871)],
  [
    "a text in the notice band goes above the captions too",
    "in the notice band",
    /^1\.\d+ up$/,
    () => put(note(), 3, -3.5871),
  ],
  [
    "a corner of the notice band",
    "in the notice band",
    /^[\d.]+ left and [\d.]+ up$/,
    () => put(dot(), 7.0437, -3.5871),
  ],
  ["in the caption band", "in the caption band", /^[\d.]+ up$/, () => put(note(), 3, -2.0371)],
  ["in the caption band, by a whole 0.01", "in the caption band", /^[\d.]+ up$/, () => put(note(), 3, -2.02)],
  [
    "past an edge and in the caption band",
    "out of the safe area",
    /^[\d.]+ left and [\d.]+ up$/,
    () => put(note(), 7.0437, -2.0371),
  ],
])("the printed move corrects the finding: %s", async (_, words, move, object) => {
  await using _run = await videoRun(await pageEngine());
  const found = await shown(() => [object()]);
  expect(found).toHaveLength(1);
  expect(found[0]).toContain(`: ${words}`);
  expect(found[0]?.split("; move it ")[1]).toMatch(move);
  const by = printedMove(found[0] ?? "");
  if (by == null) throw new Error("the finding gives no move");
  expect(await shown(() => [object().shift(by)])).toEqual([]);
  // Not farther than it must: 0.02 less in one direction leaves the finding.
  const oneLess: [number, number][] = [
    [by[0] - Math.sign(by[0]) * 0.02, by[1]],
    [by[0], by[1] - Math.sign(by[1]) * 0.02],
  ];
  const shorter = oneLess.filter((less) => less[0] !== by[0] || less[1] !== by[1]);
  const left = await Promise.all(shorter.map(async (less) => (await shown(() => [object().shift(less)])).length));
  expect(left).toEqual(shorter.map(() => 1));
});

test("content that is too large for the safe area gets no move", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await shown(() => [m.Rectangle({ width: 14.1, height: 1 })])).toEqual([
    "warning layout-frame: out of the safe area: a Rectangle (x -7.05 to 7.05, y -0.50 to 0.50); make it smaller",
  ]);
});

const over: m.Card = (s) => {
  s.play(m.FadeIn(m.Text("over the notice", { fontSize: 28 }).toEdge(m.LEFT, { buff: 0.35 }).setY(-3.8)));
};

test("a text over the notice of a card is an overlap that names it", async () => {
  await using _run = await videoRun(await pageEngine());
  const found = await findings(() => {}, { picture: { notice: "Confidential — do not share", card: over } });
  expect(found.some((f) => f.includes("layout-overlap") && f.includes("Confidential"))).toBe(true);
  expect((await findings(() => {}, { picture: { card: over } })).some((f) => f.includes("layout-overlap"))).toBe(false);
});

test("a video whose theme has no rule has no finding of the layout", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await shown(() => [label("tiny", 10), label("ok 日本", 28).moveTo([7, 0])], { rules: {} })).toEqual([]);
});

/** A chapter that shows a small text and a title, and then goes close to the small text. */
const goClose = (width: number) => (s: m.Scene) => {
  const small = label("small", 14).moveTo([3, 1]);
  const title = label("title", 40).moveTo([-4, 3]);
  s.play(m.FadeIn(small), m.FadeIn(title));
  s.play(s.camera.frame.animate.moveTo(small).set({ width }));
};

/** A chapter whose camera goes far from a title, in two steps. */
const goFar = (s: m.Scene) => {
  const title = label("title", 40);
  s.play(m.FadeIn(title));
  s.play(s.camera.frame.animate.scale(2));
  s.play(s.camera.frame.animate.scale(2));
};

/** A chapter whose camera goes close, so that its edge cuts a text and another text is at its bottom. */
const cutting = (s: m.Scene) => {
  const square = m.Square({ sideLength: 1 }).moveTo([-1.5, 1.4]);
  const cut = label("a long text on the left", 40);
  const bottom = label("low", 40).moveTo([2, -1.8]);
  s.play(m.FadeIn(square), m.FadeIn(cut), m.FadeIn(bottom));
  // The edge of the view goes through the square and the first text; the second text is at its bottom.
  s.play(s.camera.frame.animate.moveTo([2, 0]).scale(0.5));
  // A thing in screen space is at the same place in each view.
  s.addFixedInFrameMobjects(label("logo", 40).moveTo([-5, 3]));
  s.play(m.Restore(s.camera.frame));
};

test("a text has the size and the place that the camera shows", async () => {
  await using _run = await videoRun(await pageEngine());
  // The full picture shows the text too small. The close one shows it two times larger, and the title,
  // which is fully outside, is no finding.
  expect(await findings(goClose(7), {})).toEqual(['warning layout-tiny: tiny text (14): "small"']);
  // A far camera makes the title too small also: a text has one finding for each view.
  expect(await findings(goFar, {})).toEqual([
    'warning layout-tiny: tiny text (20): "title"',
    'warning layout-tiny: tiny text (10): "title"',
  ]);
});

test("a close camera that cuts a text or puts it in the notice band", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await findings(cutting, {})).toEqual([
    'warning layout-frame: cut by the edge of what the camera shows: "a long text on the left"',
    'warning notice-overlap: in the notice band: "low"',
  ]);
});

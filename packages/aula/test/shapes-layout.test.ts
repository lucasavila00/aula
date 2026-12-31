// The shape constructors and layout methods of issue #149, as in Manim CE: the style options of
// every shape, the Line options, alignedEdge, arrange's center, arrangeInGrid's options,
// alignTo a point, the width and height setters, Arc's arcCenter and Text's t2c.
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { pageEngine } from "aula-engine/test";

const BLUE: m.Color = "#58C4DD";
const RED: m.Color = "#FC6255";

const round = (p: m.Point): string =>
  p.map((x) => (Object.is(Math.round(x * 1000) / 1000, -0) ? 0 : Math.round(x * 1000) / 1000)).join(", ");

function style(mob: m.Mobject): string {
  const fill = `fill ${mob.getFillColor()} ${String(mob.getFillOpacity())}`;
  return `${fill}, stroke ${mob.getStrokeColor()} ${String(mob.getStrokeWidth())} ${String(mob.getStrokeOpacity())}`;
}

test("every shape takes Manim's style options", async () => {
  await using _run = await videoRun(await pageEngine());
  const shapes = {
    Circle: m.Circle({ radius: 1, color: BLUE, fillOpacity: 0.5 }),
    Square: m.Square({ fillColor: RED, fillOpacity: 1, strokeWidth: 0 }),
    Rectangle: m.Rectangle({ width: 2, height: 1, strokeColor: RED, strokeOpacity: 0.5 }),
    RoundedRectangle: m.RoundedRectangle({ cornerRadius: 0.2, color: RED, strokeColor: BLUE }),
    Polygon: m.Polygon([0, 0], [1, 0], [0, 1], { color: BLUE }),
    Ellipse: m.Ellipse({ strokeWidth: 2 }),
    Arc: m.Arc({ color: RED }),
    AnnularSector: m.AnnularSector({ color: BLUE }),
    Triangle: m.Triangle({ fillOpacity: 1 }),
    RegularPolygon: m.RegularPolygon(5, { color: RED }),
    Star: m.Star(5, { outerRadius: 2, color: BLUE }),
    Line: m.Line(m.LEFT, m.RIGHT, { color: RED, strokeWidth: 8 }),
    Dot: m.Dot([1, 1], { color: RED }),
    Default: m.Circle(),
  };
  expect(Object.fromEntries(Object.entries(shapes).map(([k, v]) => [k, style(v)]))).toMatchInlineSnapshot(`
    {
      "AnnularSector": "fill #58C4DD 1, stroke #58C4DD 0 1",
      "Arc": "fill #FC6255 0, stroke #FC6255 4 1",
      "Circle": "fill #58C4DD 0.5, stroke #58C4DD 4 1",
      "Default": "fill #FC6255 0, stroke #FC6255 4 1",
      "Dot": "fill #FC6255 1, stroke #FC6255 0 1",
      "Ellipse": "fill #FC6255 0, stroke #FC6255 2 1",
      "Line": "fill #FC6255 0, stroke #FC6255 8 1",
      "Polygon": "fill #58C4DD 0, stroke #58C4DD 4 1",
      "Rectangle": "fill #FFFFFF 0, stroke #FC6255 4 0.5",
      "RegularPolygon": "fill #FC6255 0, stroke #FC6255 4 1",
      "RoundedRectangle": "fill #FC6255 0, stroke #58C4DD 4 1",
      "Square": "fill #FC6255 1, stroke #FFFFFF 0 1",
      "Star": "fill #58C4DD 0, stroke #58C4DD 4 1",
      "Triangle": "fill #58C4DD 1, stroke #58C4DD 4 1",
    }
  `);
});

test("Line takes buff and pathArc", async () => {
  await using _run = await videoRun(await pageEngine());
  const cut = m.Line([-2, 0], [2, 0], { buff: 0.5 });
  const bent = m.Line([2, 0], [-2, 0], { pathArc: m.PI });
  const both = m.Line([2, 0], [-2, 0], { pathArc: m.PI, buff: m.PI / 2 });
  expect({
    cut: [round(cut.getStart()), round(cut.getEnd())],
    bent: [round(bent.getStart()), round(bent.getEnd()), round(bent.getTop())],
    both: [round(both.getStart()), round(both.getEnd())],
  }).toMatchInlineSnapshot(`
    {
      "bent": [
        "2, 0",
        "-2, 0",
        "0, 2",
      ],
      "both": [
        "1.414, 1.414",
        "-1.414, 1.414",
      ],
      "cut": [
        "-1.5, 0",
        "1.5, 0",
      ],
    }
  `);
});

test("nextTo and arrange take alignedEdge; arrange centers on the origin unless center is false", async () => {
  await using _run = await videoRun(await pageEngine());
  const box = m.Square({ sideLength: 2 });
  const tag = m.Square({ sideLength: 1 }).nextTo(box, m.RIGHT, { alignedEdge: m.UP });
  const list = m
    .VGroup(m.Rectangle({ width: 1, height: 0.5 }), m.Rectangle({ width: 3, height: 0.5 }))
    .shift([3, 1])
    .arrange(m.DOWN, { alignedEdge: m.LEFT });
  const kept = m
    .VGroup(m.Rectangle({ width: 1, height: 0.5 }), m.Rectangle({ width: 3, height: 0.5 }))
    .shift([3, 1])
    .arrange(m.DOWN, { center: false });
  expect({
    tag: [tag.left(), tag.top()],
    list: [round(list.getCenter()), list.submobjects.map((r) => r.left().toFixed(3))],
    kept: round(kept.submobjects[0]!.getCenter()),
  }).toMatchInlineSnapshot(`
    {
      "kept": "3, 1",
      "list": [
        "0, 0",
        [
          "-1.500",
          "-1.500",
        ],
      ],
      "tag": [
        1.25,
        1,
      ],
    }
  `);
});

const cells = (n: number): m.Mobject => m.VGroup(...Array.from({ length: n }, () => m.Square({ sideLength: 1 })));
const grid = (g: m.Mobject): string => `${g.width.toFixed(2)} x ${g.height.toFixed(2)}`;

test("arrangeInGrid takes rows, cols and buff as options, and computes a missing count", async () => {
  await using _run = await videoRun(await pageEngine());
  expect({
    square: grid(cells(6).arrangeInGrid()),
    rows: grid(cells(6).arrangeInGrid({ rows: 3, buff: 0 })),
    cols: grid(cells(5).arrangeInGrid({ cols: 2, buff: 0.5 })),
  }).toMatchInlineSnapshot(`
    {
      "cols": "2.50 x 4.00",
      "rows": "2.00 x 3.00",
      "square": "3.50 x 2.25",
    }
  `);
  expect(() => cells(7).arrangeInGrid({ rows: 2, cols: 3 })).toThrow(
    "arrangeInGrid: 2 rows and 3 columns have too few cells for 7 submobjects",
  );
});

test("alignTo takes a point; width and height are settable", async () => {
  await using _run = await videoRun(await pageEngine());
  const box = m.Square({ sideLength: 1 }).alignTo([2, 5], m.RIGHT);
  const wide = m.Rectangle({ width: 2, height: 1 });
  wide.width = 4;
  const tall = m.Rectangle({ width: 2, height: 1 });
  tall.height = 3;
  expect({
    box: round(box.getCenter()),
    wide: [wide.width, wide.height],
    tall: [tall.width, tall.height],
  }).toMatchInlineSnapshot(`
    {
      "box": "1.5, 0",
      "tall": [
        6,
        3,
      ],
      "wide": [
        4,
        2,
      ],
    }
  `);
});

test("Arc takes arcCenter", async () => {
  await using _run = await videoRun(await pageEngine());
  const arc = m.Arc({ radius: 1, startAngle: 0, angle: m.PI, arcCenter: [2, 1] });
  expect([round(arc.getStart()), round(arc.getEnd())]).toMatchInlineSnapshot(`
    [
      "3, 1",
      "1, 1",
    ]
  `);
});

test("Text t2c colours each match, or a slice of the text with its spaces", async () => {
  await using _run = await videoRun(await pageEngine());
  const colours = (t: m.Mobject): string => t.submobjects.map((g) => (g.getFillColor() === BLUE ? "b" : ".")).join("");
  expect({
    word: colours(m.Text("a cab", { t2c: { ab: BLUE } })),
    slice: colours(m.Text("Hello World", { t2c: { "[3:7]": BLUE } })),
    later: colours(m.Text("abc", { t2c: { abc: BLUE, b: RED } })),
  }).toMatchInlineSnapshot(`
    {
      "later": "b.b",
      "slice": "...bbb....",
      "word": "..bb",
    }
  `);
});

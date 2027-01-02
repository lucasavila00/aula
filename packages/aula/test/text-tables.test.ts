// Manim CE's text layouts, tables, matrices, braces, groups and helpers in `m` (#181).
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { pageEngine } from "aula-engine/test";

const r = (x: number): number => Math.round(x * 1000) / 1000;
const rp = (p: m.Point): m.Point => [r(p[0]), r(p[1])];
const size = (mob: m.Mobject): [number, number] => [r(mob.width), r(mob.height)];

test("Text options: weight and slant by key, gradient, tabs, spacing and size", async () => {
  await using _run = await videoRun(await pageEngine());
  const plain = m.Text("ab cd");
  const bold = m.Text("ab cd", { t2w: { cd: m.BOLD } });
  const slanted = m.Text("H", { slant: "ITALIC" });
  const gradient = m.Text("abc", { gradient: [m.BLACK, m.WHITE] });
  const tabbed = m.Text("a\tb", { tabWidth: 2 });
  const spaced = m.Text("a\na", { lineSpacing: 2 });
  expect({
    glyphs: bold.length,
    wider: bold.width > plain.width,
    slanted: slanted.width > m.Text("H").width,
    colours: gradient.submobjects.map((g) => g.getFillColor()),
    tabbed: tabbed.width > m.Text("a b").width,
    spaced: spaced.height > m.Text("a\na").height,
    height: r(m.Text("cash", { height: 2 }).height),
    fade: m.Text("a", { fillOpacity: 0.5 }).submobjects[0]?.getFillOpacity(),
  }).toMatchInlineSnapshot(`
    {
      "colours": [
        "#000000",
        "#7F7F7F",
        "#FFFFFF",
      ],
      "fade": 0.5,
      "glyphs": 4,
      "height": 2,
      "slanted": true,
      "spaced": true,
      "tabbed": true,
      "wider": true,
    }
  `);
});

test("a word that is not in the list of an option is an error with the list", async () => {
  await using _run = await videoRun(await pageEngine());
  const square = m.Square();
  // Plain JavaScript can give each word.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a word that the types refuse
  const word = "italics" as never;
  const errors: [() => unknown, string][] = [
    [() => m.Text("H", { slant: "italics" }), 'Text: slant must be "NORMAL", "ITALIC" or "OBLIQUE"; got "italics"'],
    [
      () => m.Text("H", { t2s: { H: "italics" } }),
      'Text: t2s["H"] must be "NORMAL", "ITALIC" or "OBLIQUE"; got "italics"',
    ],
    [() => m.Text("H", { role: word }), 'Text: role must be "body", "heading" or "mono"; got "italics"'],
    [() => m.Code({ codeString: "x", formatterStyle: word }), 'Code: formatterStyle must be "dark" or "light"'],
    [() => m.Code({ codeString: "x", background: word }), 'Code: background must be "rectangle" or "window"'],
    [() => m.Paragraph("H", { alignment: "italics" }), 'Paragraph: alignment must be "left", "center" or "right"'],
    [() => square.changeAnchorMode(word), 'changeAnchorMode: mode must be "jagged" or "smooth"'],
    [() => square.forceDirection(word), 'forceDirection: targetDirection must be "CW" or "CCW"'],
    [() => square.updateRgbasArray(word), 'updateRgbasArray: arrayName must be "fill_rgbas" or "stroke_rgbas"'],
    [() => square.setCapStyle(word), 'setCapStyle: capStyle must be "AUTO", "ROUND", "BUTT" or "SQUARE"'],
    [() => (square.jointType = word), 'jointType: jointType must be "AUTO", "ROUND", "BEVEL" or "MITER"'],
    [() => square.getMergedArray(word), 'getMergedArray: arrayAttr must be "points"; got "italics"'],
    [() => m.PolarPlane({ azimuthUnits: word }), "PolarPlane: azimuthUnits must be "],
    [() => m.PolarPlane({ azimuthDirection: word }), 'PolarPlane: azimuthDirection must be "CCW" or "CW"'],
    [
      () => m.Graph(["a", "b"], [["a", "b"]], { layout: "tree", rootVertex: "a", layoutConfig: { orientation: word } }),
      'Graph: orientation must be "up" or "down"',
    ],
  ];
  for (const [make, message] of errors) expect(make).toThrow(message);
  m.Text("H", { slant: "Normal", t2s: { H: "oblique" } });
});

test("MarkupText colours, weights and gradients by tag", async () => {
  await using _run = await videoRun(await pageEngine());
  const t = m.MarkupText(
    'a <span foreground="#FF0000">b</span> <b>c</b> <gradient from="#000000" to="#FFFFFF">de</gradient> &lt;',
  );
  expect({
    glyphs: t.length,
    colours: t.submobjects.map((g) => g.getFillColor()),
    text: t.text(),
  }).toMatchInlineSnapshot(`
    {
      "colours": [
        "#FFFFFF",
        "#FF0000",
        "#FFFFFF",
        "#000000",
        "#FFFFFF",
        "#FFFFFF",
      ],
      "glyphs": 6,
      "text": "abcde<",
    }
  `);
  expect(() => m.MarkupText("<u>x</u>")).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: MarkupText: the tag <u> is not available]`,
  );
  expect(() => m.MarkupText("<span color=#FF0000>x</span>")).toThrow(
    "MarkupText: the value of color in <span> has no quotes: color=#FF0000",
  );
  expect(() => m.MarkupText("<b>x")).toThrowErrorMatchingInlineSnapshot(`[AulaError: MarkupText: <b> is not closed]`);
});

test("Paragraph: one VGroup of glyphs for each line, aligned", async () => {
  await using _run = await videoRun(await pageEngine());
  const p = m.Paragraph("a", "bbbb", "cc", { alignment: "right" });
  expect({
    lines: p.submobjects.map((line) => line.length),
    rights: p.submobjects.map((line) => r(line.right())),
    center: rp(p.getCenter()),
  }).toMatchInlineSnapshot(`
    {
      "center": [
        0.01,
        0,
      ],
      "lines": [
        1,
        4,
        2,
      ],
      "rights": [
        0.747,
        0.747,
        0.747,
      ],
    }
  `);
});

test("BulletedList finds an item by its text, and an isolated substring inside it", async () => {
  await using _run = await videoRun(await pageEngine());
  // aula keeps the item text as the tex string; Manim CE appends a LaTeX line break.
  const list = m.BulletedList("Item 1", "Item 2", { substringsToIsolate: ["2"] });
  expect(list.texStrings).toEqual(["Item 1", "Item 2"]);
  expect(list.getPartByTex("Item 2")).toBe(list.submobjects[1]);
  list.fadeAllBut("Item 2");
  expect(list.submobjects.map((p) => p.submobjects.at(-1)?.getFamily().at(-1)?.getFillOpacity())).toEqual([0.5, 1]);
  // The dot is the first child of each part; the group of "2" holds the last glyph, in a copy too.
  expect(list.getPartByTex("2")?.submobjects).toEqual([list.submobjects[1]?.submobjects.at(-1)]);
  const copy = list.copy();
  expect(copy.getPartByTex("2")?.submobjects[0]).toBe(copy.submobjects[1]?.submobjects.at(-1));
});

test("BulletedList, Title and SingleStringMathTex", async () => {
  await using _run = await videoRun(await pageEngine());
  const list = m.BulletedList("one", "two", "three");
  list.fadeAllBut(1);
  const title = m.Title("Banks");
  const narrow = m.Title("Banks", { matchUnderlineWidthToText: true });
  const single = m.SingleStringMathTex("x^2 + y", { organizeLeftToRight: true });
  expect({
    parts: list.length,
    lefts: list.submobjects.map((p) => r(p.left())),
    fills: list.submobjects.map((p) => p.submobjects[1]?.getFillOpacity()),
    underline: r(title.underline?.width ?? 0),
    narrow: r(narrow.underline?.width ?? 0) === r(narrow.submobjects[0]?.width ?? -1),
    titleTop: r(title.top()),
    single: [single.length, single.getTexString()],
  }).toMatchInlineSnapshot(`
    {
      "fills": [
        0.5,
        1,
        0.5,
      ],
      "lefts": [
        -0.683,
        -0.683,
        -0.683,
      ],
      "narrow": true,
      "parts": 3,
      "single": [
        1,
        "x^2 + y",
      ],
      "titleTop": 3.5,
      "underline": 12.222,
    }
  `);
});

test("Table: grid, labels, lines, cells and create", async () => {
  await using _run = await videoRun(await pageEngine());
  const t = m.Table(
    [
      ["1", "22"],
      ["333", "4"],
    ],
    { rowLabels: [m.Text("r1"), m.Text("r2")], colLabels: [m.Text("c1"), m.Text("c2")], includeOuterLines: true },
  );
  t.addHighlightedCell([2, 2]);
  expect({
    rows: t.getRows().submobjects.map((row) => row.length),
    columns: t.getColumns().length,
    entries: t.getEntries().length,
    withoutLabels: t.getEntriesWithoutLabels().length,
    entry: t.getEntries([2, 2]) === t.mobTable[1]?.[1],
    labels: t.getLabels().length,
    lines: [t.getHorizontalLines().length, t.getVerticalLines().length],
    cell: size(t.getCell([2, 2])),
    first: t.submobjects[0]?.getFillColor(),
    create: t.create() instanceof m.Animation,
    center: rp(t.getCenter()),
  }).toMatchInlineSnapshot(`
    {
      "cell": [
        2.418,
        1.276,
      ],
      "center": [
        0,
        0,
      ],
      "columns": 3,
      "create": true,
      "entries": 8,
      "entry": true,
      "first": "#FFFF00",
      "labels": 4,
      "lines": [
        4,
        4,
      ],
      "rows": [
        3,
        3,
        3,
      ],
      "withoutLabels": 4,
    }
  `);
  const n = m.IntegerTable([[1, 2, 3]]);
  const d = m.DecimalTable([[1.25]]);
  const math = m.MathTable([["x^2"]]);
  expect([n.getEntries().submobjects.map((e) => e.text()), d.getEntries([1, 1]).text(), math.length > 0])
    .toMatchInlineSnapshot(`
    [
      [
        "1",
        "2",
        "3",
      ],
      "1.2",
      true,
    ]
  `);
  expect(() => m.Table([["a"], ["b", "c"]])).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: Table: not all rows of the table have the same length]`,
  );
});

test("an entry of a number table or a number matrix is a number or an object of m, and a text is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  // @ts-expect-error -- a text is no entry of a number table
  const typed = () => m.IntegerTable([["", 2]]);
  expect(typed).toThrow('IntegerTable: the entry "" is not a number');
  const { IntegerTable, DecimalTable, IntegerMatrix, DecimalMatrix } = m;
  type Make = (entries: m.NumberEntry[][]) => { getEntries(): m.Mobject };
  const all: Record<string, Make> = { IntegerTable, DecimalTable, IntegerMatrix, DecimalMatrix };
  for (const [name, make] of Object.entries(all)) {
    for (const text of ["", "3", "0x10"]) {
      const made = (): unknown => Reflect.apply(make, undefined, [[[text, 2]]]);
      expect(made).toThrow(`${name}: the entry ${JSON.stringify(text)} is not a number`);
    }
    expect(make([[m.Text("none"), 2]]).getEntries().length).toBe(2);
  }
  expect(m.IntegerTable([[m.VGroup(), 2]]).getEntries().length).toBe(2);
});

test("a letter that is not an alignment, and too few letters or sizes, are an error of a grid and of a table", async () => {
  await using _run = await videoRun(await pageEngine());
  const grid = (options: m.GridOptions) => () => m.VGroup(m.Square(), m.Circle()).arrangeInGrid(options);
  const table = (arrangeInGridConfig: m.GridConfig) => () =>
    m.Table([["a", "b"]], { colLabels: [m.Text("x"), m.Text("y")], arrangeInGridConfig });
  const row = '"u" (up), "c" (centre), "d" (down)';
  const column = '"l" (left), "c" (centre), "r" (right)';
  const wrongRow = `rowAlignments has "t": the letter of a row is ${row}`;
  const wrongColumn = `colAlignments has "u": the letter of a column is ${column}`;
  expect(grid({ rowAlignments: "t" })).toThrow(wrongRow);
  expect(grid({ colAlignments: "lu" })).toThrow(wrongColumn);
  expect(table({ rowAlignments: "ut" })).toThrow(wrongRow);
  expect(table({ colAlignments: "lu" })).toThrow(wrongColumn);
  const few = `rowAlignments must have one letter for each row: ${row}. The number of letters is 1, and the number of rows is 2`;
  expect(grid({ rows: 2, rowAlignments: "u" })).toThrow(few);
  expect(table({ rowAlignments: "u" })).toThrow(few);
  expect(table({ rowHeights: [1] })).toThrow("rowHeights has 1 values for 2");
  expect(table({ rowAlignments: "ud", colAlignments: "lr", rowHeights: [1, 1] })).not.toThrow();
});

test("a table puts its entries as arrangeInGrid does", async () => {
  await using _run = await videoRun(await pageEngine());
  const squares = () => [m.Square({ sideLength: 1 }), m.Square({ sideLength: 3 })];
  for (const config of [{ rowAlignments: "cc" }, { colAlignments: "r" }, {}]) {
    const options = { cellAlignment: m.LEFT, ...config };
    const t = m.MobjectTable(
      squares().map((square) => [square]),
      { arrangeInGridConfig: options, vBuff: 0.5 },
    );
    const grid = m.VGroup(squares()).arrangeInGrid({ rows: 2, cols: 1, buff: [1.3, 0.5], ...options });
    const places = (group: m.Mobject) => group.submobjects.map((square) => rp(square.getCenter()));
    expect(places(t.getEntries())).toEqual(places(grid));
  }
});

test("Matrix, its brackets, rows and columns, and the matrix helpers", async () => {
  await using _run = await videoRun(await pageEngine());
  const matrix = m
    .IntegerMatrix([
      [1, 20],
      [300, 4],
    ])
    .setColumnColors(m.YELLOW);
  expect({
    entries: matrix.getEntries().length,
    rows: matrix.getRows().length,
    brackets: matrix.getBrackets().length,
    bracketTaller: (matrix.getBrackets().submobjects[0]?.height ?? 0) > matrix.getEntries().height,
    colour: matrix.getColumns().submobjects[0]?.submobjects[0]?.getFillColor(),
    center: rp(matrix.getCenter()),
    tex: m.matrixToTexString([
      [1, 2],
      [3, 4],
    ]),
    column: m.matrixToTexString([1, 2]),
    det: m.getDetText(matrix, { determinant: -5996 }).length,
  }).toMatchInlineSnapshot(`
    {
      "bracketTaller": true,
      "brackets": 2,
      "center": [
        0,
        0,
      ],
      "colour": "#F7D96F",
      "column": "\\left[ \\begin{array}{c}1 \\\\ 2\\end{array} \\right]",
      "det": 5,
      "entries": 4,
      "rows": 2,
      "tex": "\\left[ \\begin{array}{cc}1 & 2 \\\\ 3 & 4\\end{array} \\right]",
    }
  `);
});

test("Brace: Manim's outline in any direction, and its labels", async () => {
  await using _run = await videoRun(await pageEngine());
  const square = m.Square({ sideLength: 2 });
  const down = m.Brace(square);
  const diagonal = m.Brace(square, m.DR);
  const between = m.BraceBetweenPoints([0, 0], [2, 0]);
  const arc = m.ArcBrace(m.Arc({ radius: 2, angle: m.PI / 2 }));
  const label = m.BraceLabel(square, "x", { braceDirection: m.LEFT });
  label.changeLabel("y");
  expect({
    down: [size(down), rp(down.getTip()), rp(down.getDirection())],
    diagonal: rp(diagonal.getDirection()),
    between: rp(between.getDirection()),
    arc: rp(arc.getCenter()),
    label: [label.length, label.label.getX() < label.brace.getX()],
    text: m.BraceText(square, "side").label.text(),
  }).toMatchInlineSnapshot(`
    {
      "arc": [
        1.2,
        1.2,
      ],
      "between": [
        0,
        -1,
      ],
      "diagonal": [
        0.707,
        -0.707,
      ],
      "down": [
        [
          2,
          0.273,
        ],
        [
          0,
          -1.473,
        ],
        [
          0,
          -1,
        ],
      ],
      "label": [
        2,
        true,
      ],
      "text": "side",
    }
  `);
});

test("Group, VDict, VectorizedPoint, CurvesAsSubmobjects and DashedVMobject", async () => {
  await using _run = await videoRun(await pageEngine());
  const a = m.Square();
  const b = m.Circle();
  const d = m.VDict({ a, b });
  d.set("c", m.Dot());
  d.remove("a");
  const p = m.VectorizedPoint([1, 2]);
  const curves = m.CurvesAsSubmobjects(m.Square());
  const dashes = m.DashedVMobject(m.Line([0, 0], [4, 0]), { numDashes: 4, dashedRatio: 0.25, dashOffset: 0.5 });
  expect({
    group: m.Group(a, b).length,
    keys: [...d.submobDict.keys()],
    values: d.getAllSubmobjects().length,
    point: [rp(p.getLocation()), p.width, p.height, rp(p.setLocation([3, 3]).getLocation())],
    curves: [curves.length, rp(curves.pointFromProportion(0.5))],
    dashes: dashes.submobjects.map((s) => [r(s.left()), r(s.right())]),
  }).toMatchInlineSnapshot(`
    {
      "curves": [
        4,
        [
          -1,
          -1,
        ],
      ],
      "dashes": [
        [
          0.625,
          0.875,
        ],
        [
          1.875,
          2.125,
        ],
        [
          3.125,
          3.375,
        ],
      ],
      "group": 2,
      "keys": [
        "b",
        "c",
      ],
      "point": [
        [
          1,
          2,
        ],
        0.01,
        0.01,
        [
          3,
          3,
        ],
      ],
      "values": 2,
    }
  `);
  expect(() => d.remove("zz")).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: VDict.remove: the key "zz" is not in the VDict]`,
  );
});

test("ScreenRectangle, trackers, Variable, numbers and the debug helpers", async () => {
  await using _run = await videoRun(await pageEngine());
  const screen = m.ScreenRectangle();
  screen.aspectRatio = 1;
  const z = m.ComplexValueTracker([1, 2]).incrementValue([1, 1]);
  const v = m.Variable(1.5, "x");
  v.tracker.setValue(3);
  v.value.update();
  const t = m.ValueTracker(0).interpolate(m.ValueTracker(2), m.ValueTracker(4), 0.25);
  const n = m.DecimalNumber(1, { fillOpacity: 0.5 }).incrementValue(2);
  expect({
    screen: [size(screen), size(m.FullScreenRectangle())],
    complex: [z.getValue(), z.animate.setValue([0, 0]) instanceof m.Animation],
    variable: [v.length, v.value.getValue()],
    tracker: t.getValue(),
    number: [n.getValue(), n.submobjects[0]?.getFillOpacity()],
    family: m.printFamily(m.VGroup(m.Square(), m.VGroup(m.Circle()))).replaceAll(/\d+/g, "#"),
    labels: m.indexLabels(m.VGroup(m.Square(), m.Circle())).length,
  }).toMatchInlineSnapshot(`
    {
      "complex": [
        [
          2,
          3,
        ],
        true,
      ],
      "family": " Mobject #
    	 SquareMobject #
    	 Mobject #
    		 CircleMobject #",
      "labels": 2,
      "number": [
        3,
        0.5,
      ],
      "screen": [
        [
          4,
          4,
        ],
        [
          14.222,
          8,
        ],
      ],
      "tracker": 2.5,
      "variable": [
        2,
        3,
      ],
    }
  `);
  const tex = m.MathTex("b", "a", "c").sortAlphabetically();
  tex.setOpacityByTex("a", 0.25, 0.75);
  expect([tex.texStrings, tex.submobjects.map((p) => p.submobjects[0]?.getFillOpacity())]).toMatchInlineSnapshot(`
    [
      [
        "a",
        "b",
        "c",
      ],
      [
        0.25,
        0.75,
        0.75,
      ],
    ]
  `);
});

test("each table takes the options of its own entries, or those of the function that makes them", async () => {
  await using _run = await videoRun(await pageEngine());
  const signed = m.DecimalTable([[1]], { elementToMobjectConfig: { numDecimalPlaces: 1, includeSign: true } });
  expect(signed.getEntries([1, 1]).submobjects.length).toBe(4);
  const own = m.Table([["2"]], {
    elementToMobject: (entry, config) => m.Integer(Number(entry), config),
    elementToMobjectConfig: { includeSign: true },
  });
  expect(own.getEntries([1, 1]).submobjects.length).toBe(2);
  // @ts-expect-error -- the entries are texts, which have no sign
  m.Table([["2"]], { elementToMobjectConfig: { includeSign: true } });
});

test("a wrong letter of a grid has one code, in arrangeInGrid and in a table", async () => {
  await using _run = await videoRun(await pageEngine());
  const wrong = { rowAlignments: "u" };
  const code: unknown = expect.objectContaining({ code: "bad-argument" });
  expect(() => m.VGroup(m.Square(), m.Square()).arrangeInGrid({ rows: 2, ...wrong })).toThrow(
    expect.objectContaining({ diagnostic: code }),
  );
  expect(() => m.Table([["a"], ["b"]], { arrangeInGridConfig: wrong })).toThrow(
    expect.objectContaining({ diagnostic: code }),
  );
});

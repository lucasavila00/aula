// Manim CE's planes, charts, graphs, vector fields, point clouds and banner in `m`.
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { pageEngine } from "aula-engine/test";
import { sceneOf } from "./scene.ts";

const r = (v: number): number => Math.round(v * 1000) / 1000;
const rp = (p: readonly number[]): number[] => p.map(r);
const fixed = (v: number): string => (Math.abs(v) < 5e-4 ? 0 : v).toFixed(3);

test("NumberLine: scales, ticks, numbers, labels and a tip shape", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = m.NumberLine({ xRange: [0, 4, 1], length: 4, includeTip: true, tipShape: m.StealthTip });
  const log = m.NumberLine({ xRange: [0, 3, 1], length: 3, scaling: m.LogBase(), includeNumbers: true });
  line.addNumbers([1, 2]).addLabels({ 3: "x" });
  expect({
    ticks: line.getTickRange(),
    tick: rp(line.getTick(2).getCenter()),
    tip: line.tip == null ? undefined : rp(line.tip.getCenter()),
    numbers: line.numbers.length,
    labels: line.labels?.length,
    n2p: rp(log.n2p(100)),
    p2n: r(log.p2n([0, 0])),
    unit: m.UnitInterval().getTickRange().length,
  }).toMatchInlineSnapshot(`
    {
      "labels": 1,
      "n2p": [
        0.5,
        0,
      ],
      "numbers": 2,
      "p2n": 31.623,
      "tick": [
        0,
        0,
      ],
      "ticks": [
        0,
        1,
        2,
        3,
      ],
      "tip": [
        1.825,
        -0,
      ],
      "unit": 11,
    }
  `);
});

test("planes: grid lines, complex numbers, polar labels and smooth maps", async () => {
  await using _run = await videoRun(await pageEngine());
  const plane = m.NumberPlane({ xRange: [-2, 2, 1], yRange: [-2, 2, 1], xLength: 4, yLength: 4 });
  const complex = m.ComplexPlane({ xRange: [-2, 2, 1], yRange: [-2, 2, 1], xLength: 4, yLength: 4 });
  const polar = m.PolarPlane({ radiusMax: 2, size: 4 }).addCoordinates();
  const vector = plane.getVector([1, 1]);
  plane.applyFunction(([x, y]) => [x + 0.1 * y * y, y]);
  expect({
    background: plane.backgroundLines.length,
    faded: plane.fadedLines.length,
    vector: rp(vector.getEnd()),
    complex: rp(complex.n2p([1, -1])),
    number: complex.p2n([1, 1]).map(r),
    polar: rp(polar.pr2pt(1, m.PI / 2)),
    polarLabels: polar.coordinateLabels?.length,
    smooth: plane.makeSmoothAfterApplyingFunctions,
  }).toMatchInlineSnapshot(`
    {
      "background": 6,
      "complex": [
        1,
        -1,
      ],
      "faded": 0,
      "number": [
        1,
        1,
      ],
      "polar": [
        0,
        1,
      ],
      "polarLabels": 2,
      "smooth": true,
      "vector": [
        1,
        1,
      ],
    }
  `);
});

test("Axes: plots, colour scales, areas, Riemann rectangles and line graphs", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes({ xRange: [0, 4, 1], yRange: [0, 16, 4], xLength: 4, yLength: 4 });
  const graph = axes.plot((x) => x * x, { colorscale: [m.BLUE, m.RED] });
  const area = axes.getArea(graph, { xRange: [0, 2] });
  const rects = axes.getRiemannRectangles(graph, { xRange: [0, 2], dx: 0.5 });
  const lines = axes.plotLineGraph([0, 1, 2], [0, 4, 8]);
  expect({
    end: rp(graph.getEnd()),
    colours: [graph.submobjects[0]?.getStrokeColor(), graph.submobjects.at(-1)?.getStrokeColor()],
    slope: r(axes.slopeOfTangent(2, graph)),
    area: area.hasPoints(),
    rects: rects.length,
    lineGraph: lines.get("vertex_dots")?.length,
    axes: axes.getAxes().length,
  }).toMatchInlineSnapshot(`
    {
      "area": true,
      "axes": 2,
      "colours": [
        "#58C4DD",
        "#F3665B",
      ],
      "end": [
        2,
        2,
      ],
      "lineGraph": 3,
      "rects": 4,
      "slope": 4,
    }
  `);
});

test("Axes: each line stops at the base of its tip, as in Manim (#285)", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes({ xRange: [-2, 2, 1], yRange: [-2, 2, 1], axisConfig: { color: m.WHITE } });
  const leaves = axes.familyMembersWithPoints().map((leaf) => {
    const ps = leaf.getPoints();
    const [xs, ys] = [ps.map((p) => p[0]), ps.map((p) => p[1])];
    const [low, high] = [
      [Math.min(...xs), Math.min(...ys)],
      [Math.max(...xs), Math.max(...ys)],
    ];
    return `${ps.length} ${leaf.getStrokeWidth()} [${low.map(fixed).join(", ")}] [${high.map(fixed).join(", ")}]`;
  });
  expect(leaves).toMatchInlineSnapshot(`
    [
      "4 2 [-6.000, 0.000] [5.650, 0.000]",
      "12 2 [5.650, -0.175] [6.000, 0.175]",
      "4 2 [-6.000, -0.100] [-6.000, 0.100]",
      "4 2 [-3.000, -0.100] [-3.000, 0.100]",
      "4 2 [3.000, -0.100] [3.000, 0.100]",
      "4 2 [0.000, -3.000] [0.000, 2.650]",
      "12 2 [-0.175, 2.650] [0.175, 3.000]",
      "4 2 [-0.100, -3.000] [0.100, -3.000]",
      "4 2 [-0.100, -1.500] [0.100, -1.500]",
      "4 2 [-0.100, 1.500] [0.100, 1.500]",
    ]
  `);
});

test("BarChart and SampleSpace", async () => {
  await using _run = await videoRun(await pageEngine());
  const chart = m.BarChart([1, 3, 2], { barNames: ["a", "b", "c"], yRange: [0, 4, 1] });
  const before = chart.bars.submobjects.map((b) => r(b.height));
  chart.changeBarValues([2, 2, 2]);
  const space = m.SampleSpace().divideHorizontally(0.25);
  expect({
    before,
    after: chart.bars.submobjects.map((b) => r(b.height)),
    parts: space.horizontalParts?.length,
  }).toMatchInlineSnapshot(`
    {
      "after": [
        2,
        2,
        2,
      ],
      "before": [
        1,
        3,
        2,
      ],
      "parts": 2,
    }
  `);
});

test("Graph and DiGraph: layouts and edges", async () => {
  await using _run = await videoRun(await pageEngine());
  const g = m.Graph(
    [1, 2, 3, 4],
    [
      [1, 2],
      [2, 3],
      [3, 4],
    ],
    { layout: "circular" },
  );
  const d = m.DiGraph(["a", "b"], [["a", "b"]], { layout: "tree", rootVertex: "a" });
  expect({
    vertices: g.vertices.size,
    edges: g.edges.size,
    one: rp(g.get(1).getCenter()),
    tree: [rp(d.get("a").getCenter()), rp(d.get("b").getCenter())],
  }).toMatchInlineSnapshot(`
    {
      "edges": 3,
      "one": [
        2,
        -0,
      ],
      "tree": [
        [
          0,
          2,
        ],
        [
          0,
          -2,
        ],
      ],
      "vertices": 4,
    }
  `);
});

test("ArrowVectorField: arrows and colours of a field", async () => {
  await using _run = await videoRun(await pageEngine());
  const field = m.ArrowVectorField(([x, y]) => [-y, x], { xRange: [-1, 1, 1], yRange: [-1, 1, 1] });
  const single = m.ArrowVectorField(([x]) => [x, 0], { xRange: [-1, 1], yRange: [0, 0], color: m.RED });
  const zero = field.getVector([0, 0]);
  expect({
    arrows: field.length,
    oneOne: rp(field.getVector([1, 0]).getEnd()),
    colour: field.posToColor([1, 1]),
    single: single.submobjects[0]?.getStrokeColor(),
    zero: r(zero.getLength()),
    shifted: m.VectorField.shiftFunc(([x, y]) => [x, y], [1, 0])([1, 1]),
  }).toMatchInlineSnapshot(`
    {
      "arrows": 9,
      "colour": "#F7CA6B",
      "oneOne": [
        1,
        0.329,
      ],
      "shifted": [
        0,
        1,
      ],
      "single": "#FC6255",
      "zero": 0,
    }
  `);
});

test("VectorField: nudge", async () => {
  await using _run = await videoRun(await pageEngine());
  const field = m.VectorField(() => [1, 0]);
  const dot = m.Dot();
  field.nudge(dot, 2, 4);
  field.add(m.Dot([0, 1])).nudgeSubmobjects();
  expect({ dot: rp(dot.getCenter()), sub: rp(field.submobjects[0]?.getCenter() ?? [0, 0]) }).toMatchInlineSnapshot(`
    {
      "dot": [
        2,
        0,
      ],
      "sub": [
        1,
        1,
      ],
    }
  `);
});

test("plotImplicitCurve: the curve of ImplicitFunction at the coordinates of the axes", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes({ xRange: [-3, 3, 1], yRange: [-2, 2, 1], xLength: 3, yLength: 3 }).shift([1, 0.5]);
  const [lo, hi] = axes.plotImplicitCurve((x, y) => x * x + y * y - 1).bounds() ?? [m.ORIGIN, m.ORIGIN];
  const [left, bottom] = axes.c2p(-1, -1);
  const [right, top] = axes.c2p(1, 1);
  const away = [lo[0] - left, lo[1] - bottom, hi[0] - right, hi[1] - top].map(Math.abs);
  expect(Math.max(...away)).toBeLessThan(0.02);
});

test("a wrong number is an error that names the argument", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes({ xRange: [-3, 3, 1], yRange: [-2, 2, 1] });
  const wrong: [make: () => unknown, message: string][] = [
    [() => m.BarChart([1, NaN]), "BarChart: values[1] must be a finite number; got the number NaN"],
    [() => m.Square().roundCorners({ radius: NaN }), "Polygram.roundCorners: radius[0] must be a finite number"],
    [() => m.Rectangle({ gridXstep: NaN }), "Rectangle: gridXstep must be a finite number"],
    [
      () => axes.plotImplicitCurve((x) => x, { maxQuads: NaN }),
      "ImplicitFunction: maxQuads must be a finite number; got the number NaN",
    ],
    [
      () => m.ArrowVectorField(([x]) => [x, 1], { colorScheme: () => NaN }),
      "VectorField: value must be a finite number; got the number NaN",
    ],
    [() => m.VectorField(() => [0, 1], { colors: [] }).posToColor([0, 0]), "VectorField: colors must be a list of one"],
    [() => m.StreamLines(() => [0, 1], { dt: 0 }), "StreamLines: dt must be a number > 0; got the number 0"],
    [() => m.choose(NaN, 1), "choose: n must be a finite number"],
    [
      () => m.findIntersection([[0, 0]], [], [[1, -1]], [m.UP]),
      "findIntersection: the lists have 1, 0, 1 and 1 items: give four lists of the same length",
    ],
  ];
  for (const [make, message] of wrong) expect(make).toThrow(message);
});

test("StreamLines: the lines", async () => {
  await using _run = await videoRun(await pageEngine());
  const lines = m.StreamLines(([x, y]) => [-y, x], {
    xRange: [-1, 1, 1],
    yRange: [-1, 1, 1],
    virtualTime: 1,
    color: m.BLUE,
  });
  const full = lines.streamLines.map((l) => l.getPoints().length);
  expect({ count: lines.streamLines.length, full }).toMatchInlineSnapshot(`
    {
      "count": 9,
      "full": [
        84,
        84,
        84,
        84,
        84,
        84,
        84,
        84,
        84,
      ],
    }
  `);
});

// Manim's camera draws each point as a square of `strokeWidth` pixels of the frame: 4 of the 854
// pixels of the width for a default `Point` (#319).
test("a Point is a square of its stroke width in pixels", async () => {
  await using _run = await videoRun(await pageEngine());
  const point = m.Point([1, 0], { color: m.WHITE });
  expect(r((point.width * 854) / m.FRAME_WIDTH)).toBe(4);
  expect(r((point.height * 854) / m.FRAME_WIDTH)).toBe(4);
});

test("point clouds: points, colours and Point", async () => {
  await using _run = await videoRun(await pageEngine());
  const cloud = m.PMobject({ strokeWidth: 4 }).addPoints(
    [
      [0, 0],
      [1, 0],
      [2, 0],
    ],
    { color: m.RED },
  );
  cloud.setColorByGradient(m.RED, m.BLUE).thinOut(2);
  const line = m.Mobject1D({ density: 2 }).addLine([0, 0], [1, 0]);
  const dot = m.PointCloudDot({ radius: 0.3, density: 10 });
  const point = m.Point([1, 2]);
  const group = m.PGroup(cloud, point);
  expect({
    rgbas: cloud.getAllRgbas().map(rp),
    line: line.getAllRgbas().length,
    dot: dot.getAllRgbas().length,
    point: rp(point.getCenter()),
    pointColour: point.getColor(),
    group: group.getAllRgbas().length,
    proportion: rp(group.pointFromProportion(1)),
    width: point.getStrokeWidth(),
  }).toMatchInlineSnapshot(`
    {
      "dot": 30,
      "group": 3,
      "line": 2,
      "point": [
        1,
        2,
      ],
      "pointColour": "#000000",
      "proportion": [
        1,
        2,
      ],
      "rgbas": [
        [
          0.988,
          0.384,
          0.333,
          1,
        ],
        [
          0.345,
          0.769,
          0.867,
          1,
        ],
      ],
      "width": 4,
    }
  `);
});

test("ManimBanner: the logo, create and expand", async () => {
  await using _run = await videoRun(await pageEngine());
  const banner = m.ManimBanner();
  const width = banner.width;
  const create = banner.create();
  const expand = banner.expand();
  expect({
    parts: banner.length,
    width: r(width),
    letters: banner.anim.length,
    create: create instanceof m.Animation,
    expand: expand instanceof m.Animation,
  }).toMatchInlineSnapshot(`
    {
      "create": true,
      "expand": true,
      "letters": 4,
      "parts": 3,
      "width": 5.699,
    }
  `);
  const direction: string = "up";
  // @ts-expect-error -- a direction that is not left, right or center
  expect(() => banner.expand(1, direction)).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: expand: direction must be "left", "right" or "center"; got "up"]`,
  );
});

test("a plot, its area and its points follow axes that moved", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes({ xRange: [0, 4, 1], yRange: [0, 4, 1], xLength: 4, yLength: 4 });
  const graph = axes.plot((x) => x);
  const area = axes.getArea(graph);
  const bars = axes.getRiemannRectangles(graph, { dx: 1 });
  const before = [graph.function(2), axes.plot((x) => x).getEnd(), area.getCenter(), bars.getCenter()];
  axes.shift([1, 0.5]);
  graph.shift([1, 0.5]);
  const after = [
    graph.function(2),
    axes.plot((x) => x).getEnd(),
    axes.getArea(graph).getCenter(),
    axes.getRiemannRectangles(graph, { dx: 1 }).getCenter(),
  ];
  expect(after.map(rp)).toEqual(before.map(([x, y]) => rp([x + 1, y + 0.5])));
  expect(rp(axes.p2c(graph.function(2)))).toEqual([2, 2]);
});

test("a plot in alwaysRedraw follows axes that move, on each step", async () => {
  await using _run = await videoRun(await pageEngine());
  let steps = 0;
  await sceneOf((s) => {
    const axes = m.Axes({ xRange: [0, 4, 1], yRange: [0, 4, 1], xLength: 4, yLength: 4 });
    const curve = m.alwaysRedraw(() => {
      const graph = axes.plot((x) => x);
      expect(rp(graph.getStart())).toEqual(rp(axes.xAxis.getStart()));
      steps += 1;
      return graph;
    });
    const start = curve.getStart();
    s.add(axes, curve);
    s.play(axes.animate.shift([1, 0.5]));
    expect(rp(curve.getStart())).toEqual(rp([start[0] + 1, start[1] + 0.5]));
  });
  expect(steps).toBeGreaterThan(60);
});

test("a wrong option of a vertex is an error, and a vertex type of the author takes its own options", async () => {
  await using _run = await videoRun(await pageEngine());
  const names: string[] = ["a", "b"];
  expect(() => m.Graph(names, [], { vertexConfig: { colour: "#ff0000" } })).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: Graph: vertexConfig has the key "colour", which is not an option and not one of its vertices]`,
  );
  const styled = m.Graph(names, [["a", "b"]], {
    vertexConfig: { radius: 0.2, b: { radius: 0.5 } },
    edgeConfig: { strokeWidth: 2, "a,b": { strokeWidth: 9 } },
  });
  expect([styled.get("a").width, styled.get("b").width, styled.get(["a", "b"]).getStrokeWidth()])
    .toMatchInlineSnapshot(`
    [
      0.40000000000000013,
      1,
      9,
    ]
  `);
  expect(() => styled.addVertices("c", { vertexConfig: { colour: "#ff0000" } })).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: addVertices: vertexConfig has the key "colour", which is not an option and not one of its vertices]`,
  );
  const more = styled.addVertices("c", "d", { vertexConfig: { fillOpacity: 0.5, d: { radius: 0.4 } } });
  expect(more.map((v) => [v.width.toFixed(1), v.getFillOpacity()])).toEqual([
    ["0.4", 0.5],
    ["0.8", 0.5],
  ]);
  styled.addEdges(["a", "c"], ["a", "d"], { edgeConfig: { strokeColor: "#FF0000", "a,d": { strokeWidth: 5 } } });
  const looks = (): unknown[] =>
    ["c", "d"].map((v) => [styled.get(["a", v]).getStrokeColor(), styled.get(["a", v]).getStrokeWidth()]);
  expect(looks()).toEqual([
    ["#FF0000", 2],
    ["#FF0000", 5],
  ]);
  styled.updateEdges();
  expect(looks()).toEqual([
    ["#FF0000", 2],
    ["#FF0000", 5],
  ]);
  const labels = { a: m.Square({ sideLength: 0.5 }) };
  expect(m.Graph(names, [], { labels }).get("a").width).toBeCloseTo(m.LabeledDot(labels.a).width);
  const squares = m.Graph(names, [], { vertexType: () => m.Square(), vertexConfig: { sideLength: 2 } });
  expect(squares.get("a").width).toBe(2);
  // @ts-expect-error -- an edge has no option `colour`
  expect(() => m.Graph(names, [], { edgeConfig: { colour: "#ff0000" } })).toThrow(
    'Graph: edgeConfig has the key "colour", which is not an option and not an edge',
  );
});

test("a name in the options of a graph is one of its vertices or edges, and each vertex has a position", async () => {
  await using _run = await videoRun(await pageEngine());
  const names: string[] = ["a", "b", "color"];
  const edges: [string, string][] = [["a", "b"]];
  const red = { strokeColor: "#FF0000" };
  const errors: [() => unknown, string][] = [
    [
      () => m.Graph(names, edges, { edgeConfig: { "a,color": red } }),
      'Graph: edgeConfig has "a,color", which is not one of its edges',
    ],
    [
      () => m.DiGraph(names, edges, { edgeConfig: { "b,a": red } }),
      'DiGraph: edgeConfig has "b,a", which is not one of its edges',
    ],
    [
      () => m.Graph(names, edges, { edgeConfig: { "a,b": red, "b,a": red } }),
      'Graph: edgeConfig has the edge "a,b" two times, one in each direction',
    ],
    [
      () => m.Graph(names, edges).addEdges(["b", "color"], { edgeConfig: { "a,b": red } }),
      'addEdges: edgeConfig has "a,b", which is not one of its edges',
    ],
    [
      () => m.Graph(names, edges, { vertexConfig: { color: "#FF0000" } }),
      'Graph: vertexConfig has color: "#FF0000", and "color" is a vertex of the graph',
    ],
    [
      () => m.Graph(names, edges, { layout: { a: [0, 0], b: [1, 0] } }),
      'Graph: layout has no position for the vertex "color"',
    ],
    [
      () => m.Graph(["a"], [], { layout: { a: [0, 0], z: [1, 0] } }),
      'Graph: layout has "z", which is not one of its vertices',
    ],
    [
      () => m.Graph(names, edges, { layout: "shell", layoutConfig: { nlist: [["a"], ["b"]] } }),
      'Graph: nlist has no shell for the vertex "color"',
    ],
    [
      () => m.Graph(names, edges, { layout: "partite", partitions: [["a", "z"]] }),
      'Graph: partitions has "z", which is not a vertex of the graph',
    ],
    [
      // @ts-expect-error: not a name of LayoutName
      () => m.Graph(names, edges, { layout: "spring_layout" }),
      expect.objectContaining({
        message: 'Graph: the "spring_layout" layout is not available',
        hint: "write one of circular, kamada_kawai, partite, random, shell, spectral, spiral, spring, tree, or give the position of each vertex",
      }),
    ],
    [() => m.Graph(names, [["a", "z"]]), 'Graph: the edge ["a","z"] has "z", which is not one of its vertices'],
    [
      () => m.Graph(names, edges, { labels: { z: m.Text("z") } }),
      'Graph: labels has "z", which is not one of its vertices',
    ],
    [
      () => m.Graph(names, edges).addVertices("c", { positions: { z: [0, 0] } }),
      'addVertices: positions has "z", which is not one of its vertices',
    ],
  ];
  for (const [make, message] of errors) expect(make).toThrow(message);
  // The two directions are one edge of a Graph.
  expect(
    m
      .Graph(names, edges, { edgeConfig: { "b,a": red } })
      .get(["a", "b"])
      .getStrokeColor(),
  ).toBe("#FF0000");
});

test("a label of a NumberLine that shows another number is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = m.NumberLine({ xRange: [0, 3, 1] });
  const axes = m.Axes({ xRange: [0, 3, 1], yRange: [0, 3, 1] });
  const message =
    "NumberLine: the number 0.5 has more decimal places than its label shows: the step of xRange gives the labels 0";
  for (const make of [
    () => m.NumberLine({ xRange: [0, 3, 1], numbersToInclude: [0.5] }),
    () => m.NumberLine({ xRange: [0.5, 3, 1], includeNumbers: true }),
    () => line.copy().addNumbers([1, 0.5]),
    () => line.getNumberMobject(0.5),
    () => axes.addCoordinates([0.5]),
  ]) {
    expect(make).toThrow(message);
  }
  expect(() => m.UnitInterval({ numbersToInclude: [0.25] })).toThrow("the number 0.25 has more decimal places");
  // The author gave the places, or the difference is only the error of a computed number.
  m.NumberLine({ xRange: [0, 3, 1], numbersToInclude: [1 / 3], decimalNumberConfig: { numDecimalPlaces: 2 } });
  m.NumberLine({ xRange: [0, 1, 0.1], numbersToInclude: [0.1 + 0.2] });
  line.getNumberMobject(0.5, { numDecimalPlaces: 1 });
});

test("the numbers of a NumberLine and of Axes take each option of decimalNumberConfig", async () => {
  await using _run = await videoRun(await pageEngine());
  const config: m.DecimalNumberOptions = {
    numDecimalPlaces: 1,
    includeSign: true,
    groupWithCommas: false,
    unit: "%",
    fontSize: 20,
    color: "#FF0000",
    strokeWidth: 2,
    fillOpacity: 0.5,
  };
  const looks = (n: m.Mobject): unknown => [
    n.submobjects.length,
    Math.round(n.fontSize),
    n.getFillColor(),
    n.submobjects[0]?.getStrokeWidth(),
    n.submobjects[0]?.getFillOpacity(),
  ];
  const opts: m.NumberLineOptions = { xRange: [1000, 3000, 1000], length: 6, decimalNumberConfig: config };
  const line = m.NumberLine({ ...opts, includeNumbers: true });
  // `+1000.0%` has 8 glyphs. `addNumbers` makes the same numbers.
  const all = Array.from({ length: 3 }, () => [8, 20, "#FF0000", 2, 0.5]);
  expect(line.numbers.submobjects.map(looks)).toEqual(all);
  expect(m.NumberLine(opts).addNumbers().numbers.submobjects.map(looks)).toEqual(all);
  const axes = m.Axes({
    xRange: [0, 3],
    yRange: [0, 3],
    axisConfig: { includeNumbers: true, decimalNumberConfig: config },
  });
  expect(axes.yAxis.numbers.submobjects.map(looks)).toEqual([1, 2].map(() => [5, 20, "#FF0000", 2, 0.5]));
});

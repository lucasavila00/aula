// Manim CE's transforms, methods and mobjects that issue #149 adds: TransformFromCopy,
// MoveToTarget, Restore, the placing and Line methods, removeUpdater, the points and tips of
// #156, Brace labels, DecimalNumber, Integer, NumberLine and Axes.
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { pageEngine } from "aula-engine/test";

const round = (p: readonly number[]) => p.map((x) => Number(x.toFixed(3)));

const right = (d: m.Mobject) => {
  d.shift([1, 0]);
};
const up = (d: m.Mobject) => {
  d.shift([0, 1]);
};

test("TransformFromCopy leaves the source; MoveToTarget and Restore", async () => {
  await using _run = await videoRun(await pageEngine());
  const source = m.Square({ sideLength: 1 });
  const target = m.Circle({ radius: 2 }).moveTo([3, 0]);
  const copy = m.TransformFromCopy(source, target);
  copy.begin();
  copy.finish();
  expect([source.width, target.width, target.getX()].map((x) => x.toFixed(3))).toMatchInlineSnapshot(`
    [
      "1.000",
      "4.000",
      "3.000",
    ]
  `);

  const dot = m.Dot([0, 0]);
  dot.saveState();
  dot.generateTarget();
  dot.target.shift(m.RIGHT).scale(2);
  const toTarget = m.MoveToTarget(dot);
  toTarget.begin();
  toTarget.finish();
  expect(round(dot.getCenter())).toMatchInlineSnapshot(`
    [
      1,
      0,
    ]
  `);
  const restore = m.Restore(dot);
  restore.begin();
  restore.finish();
  expect(round(dot.getCenter())).toMatchInlineSnapshot(`
    [
      0,
      0,
    ]
  `);
  expect(() => m.MoveToTarget(m.Dot())).toThrow("MoveToTarget: the Mobject has no target");
  expect(() => m.Dot().target).toThrow("target: the Mobject has no target");
});

test("center, setX, setY, getCorner, getEdgeCenter and the Line getters", async () => {
  await using _run = await videoRun(await pageEngine());
  const box = m.Rectangle({ width: 2, height: 1 }).shift([3, 2]);
  expect([round(box.getCorner(m.UR)), round(box.getEdgeCenter(m.LEFT))]).toMatchInlineSnapshot(`
    [
      [
        4,
        2.5,
      ],
      [
        2,
        2,
      ],
    ]
  `);
  box.setX(0, m.LEFT).setY(-1);
  expect(round(box.getCenter())).toMatchInlineSnapshot(`
    [
      1,
      -1,
    ]
  `);
  const center = box.animate.center();
  center.begin();
  center.finish();
  expect(round(box.getCenter())).toMatchInlineSnapshot(`
    [
      0,
      0,
    ]
  `);
  const line = m.Line([0, 0], [3, 4]);
  expect([line.getLength(), line.getAngle().toFixed(4), round(line.getUnitVector()), line.getVector()])
    .toMatchInlineSnapshot(`
      [
        5,
        "0.9273",
        [
          0.6,
          0.8,
        ],
        [
          3,
          4,
        ],
      ]
    `);
});

test("removeUpdater removes one updater", async () => {
  await using _run = await videoRun(await pageEngine());
  const dot = m.Dot();
  dot.addUpdater(right).addUpdater(up);
  dot.update();
  dot.removeUpdater(right);
  dot.update();
  expect(round(dot.getCenter())).toMatchInlineSnapshot(`
    [
      1,
      2,
    ]
  `);
});

// oxlint-disable typescript/unbound-method -- the test is that `dot.shift` is bound to `dot`
test("a method of an object stays bound to it", async () => {
  await using _run = await videoRun(await pageEngine());
  const dot = m.Dot();
  const { shift } = dot;
  shift([1, 0]);
  dot.addUpdater(dot.center);
  dot.shift([2, 0]);
  dot.removeUpdater(dot.center);
  dot.update();
  expect(round(dot.getCenter())).toEqual([3, 0]);

  const own = m.Dot();
  own.getCenter = () => [0, 5];
  expect(own.getCenter()).toEqual([0, 5]);
  expect(dot.getCenter()).not.toEqual([0, 5]);
});
// oxlint-enable typescript/unbound-method

test("points, setPointsSmoothly, CubicBezier and addTip", async () => {
  await using _run = await videoRun(await pageEngine());
  const faded = m.Line([0, 0], [1, 0]).setStroke({ opacity: 0.3 });
  faded.setPoints(m.Square({ sideLength: 2 }).getPoints());
  expect([faded.width, faded.isClosed(), faded.getStrokeOpacity()]).toMatchInlineSnapshot(`
    [
      2,
      true,
      0.3,
    ]
  `);
  const curve = m.Line().setPointsSmoothly([
    [0, 0],
    [1, 1],
    [2, 0],
  ]);
  expect(curve.getPoints().length).toMatchInlineSnapshot(`8`);
  expect(round(m.CubicBezier([0, 0], [0, 1], [1, 1], [1, 0]).pointFromProportion(0.5))).toMatchInlineSnapshot(`
    [
      0.5,
      0.75,
    ]
  `);
  const arrow = m.Line([0, 0], [2, 0]).addTip();
  expect([round(arrow.getEnd()), arrow.submobjects.length]).toMatchInlineSnapshot(`
    [
      [
        2,
        0,
      ],
      1,
    ]
  `);
  const started = m.Line().setPoints([[0, 0]]);
  expect([started.getNumCurves(), started.hasNewPathStarted(), started.getPoints()]).toEqual([0, true, [[0, 0]]]);
});

test("Brace buff, getText, getTex and putAtTip", async () => {
  await using _run = await videoRun(await pageEngine());
  const box = m.Rectangle({ width: 2, height: 1 });
  const brace = m.Brace(box, m.DOWN, { buff: 0.5 });
  expect([(box.bottom() - brace.top()).toFixed(3), round(brace.getTip()), round(brace.getDirection())])
    .toMatchInlineSnapshot(`
      [
        "0.500",
        [
          0,
          -1.273,
        ],
        [
          0,
          -1,
        ],
      ]
    `);
  const label = brace.getTex("x");
  expect(label.top() < brace.bottom()).toBe(true);
  const side = m.Brace(box, m.RIGHT);
  const text = side.getText("width");
  expect(text.left() > side.right()).toBe(true);
  const dot = m.Dot();
  expect(side.putAtTip(dot, { useNextTo: false, buff: 0 })).toBe(side);
});

test("DecimalNumber and Integer", async () => {
  await using _run = await videoRun(await pageEngine());
  const price = m.DecimalNumber(1234.5, { unit: " kg" });
  expect([price.text(), price.getValue()]).toMatchInlineSnapshot(`
    [
      "1,234.50kg",
      1234.5,
    ]
  `);
  const left = price.left();
  price.setValue(-0.001);
  expect([price.text(), price.left() === left]).toMatchInlineSnapshot(`
    [
      "0.00kg",
      true,
    ]
  `);
  const signed = m.DecimalNumber(3, { includeSign: true, numDecimalPlaces: 1 });
  expect(signed.text()).toMatchInlineSnapshot(`"+3.0"`);
  const count = m.Integer(2.5);
  expect([count.text(), count.getValue(), count.incrementValue().text()]).toMatchInlineSnapshot(`
    [
      "2",
      2,
      "3",
    ]
  `);
  const tracker = m.ValueTracker(0);
  const live = m.DecimalNumber().addUpdater((d) => d.setValue(tracker.getValue()));
  tracker.setValue(7.25);
  live.update();
  expect(live.text()).toMatchInlineSnapshot(`"7.25"`);
});

test("NumberLine maps numbers to points and back", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = m.NumberLine({ xRange: [0, 10, 2], length: 5, includeNumbers: true, includeTip: true });
  expect([round(line.n2p(4)), line.p2n([0, 1]), line.getUnitSize()]).toMatchInlineSnapshot(`
    [
      [
        -0.5,
        0,
      ],
      5,
      0.5,
    ]
  `);
  expect([line.ticks.submobjects.length, line.numbers.submobjects.map((n) => n.text()), line.tip != null])
    .toMatchInlineSnapshot(`
      [
        5,
        [
          "0",
          "2",
          "4",
          "6",
          "8",
        ],
        true,
      ]
    `);
  const half = m.NumberLine({ xRange: [-1, 1, 0.5], includeNumbers: true });
  expect(half.numbers.submobjects.map((n) => n.text())).toMatchInlineSnapshot(`
    [
      "-1.0",
      "-0.5",
      "0.0",
      "0.5",
      "1.0",
    ]
  `);
});

test("Axes: c2p, p2c, plot and axis labels", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes({ xRange: [0, 10, 1], yRange: [0, 100, 10], xLength: 10, yLength: 5 });
  expect([round(axes.c2p(0, 0)), round(axes.c2p(10, 100)), round(axes.p2c(axes.c2p(3, 40)))]).toMatchInlineSnapshot(`
    [
      [
        -5,
        -2.5,
      ],
      [
        5,
        2.5,
      ],
      [
        3,
        40,
      ],
    ]
  `);
  const graph = axes.plot((x) => x * x, { color: m.YELLOW });
  expect([round(graph.getStart()), round(graph.getEnd()), graph.getStrokeColor()]).toMatchInlineSnapshot(`
    [
      [
        -5,
        -2.5,
      ],
      [
        5,
        2.5,
      ],
      "#F7D96F",
    ]
  `);
  const labels = axes.getAxisLabels();
  expect(labels.submobjects.length).toBe(2);
  const centred = m.Axes();
  expect([round(centred.getOrigin()), centred.xAxis.width.toFixed(3), centred.yAxis.height.toFixed(3)])
    .toMatchInlineSnapshot(`
      [
        [
          0,
          0,
        ],
        "12.000",
        "6.000",
      ]
    `);
});

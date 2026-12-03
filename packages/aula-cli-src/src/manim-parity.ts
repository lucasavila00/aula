// The aula side of the Manim CE parity cases, and the comparison.
// A point or opacity farther than 1e-3 is a miss. A colour channel farther than one byte
// (1/255) is a miss: aula colours are "#RRGGBB" strings (docs/agents/api.md). A pixel channel
// farther than 12 is a miss, or farther than 20 on an antialiased edge (EDGE_PIXEL). Text,
// MathTex, Tex and Code are boxes, not pixels.
// ConvexHull is a set of corners: Manim's start and winding are not stable.
// The boolean operations are a set of curves: Manim's skia-pathops picks the start corner and
// adds a closing curve of length zero.
// Point is one centre in Manim. aula draws the square that Manim's camera draws for it, so
// the trace compares the centre and the colour, and the pixels compare the square.
// House-font and MathJax boxes are the documented difference: only their centres are compared.

import { inflateSync } from "node:zlib";

import { m, renderScene, type Leaf } from "@beff/aula";

import { framePng } from "./frame-png.ts";

const TRACE = 1e-3;
const BYTE = 1 / 255;
const PIXEL = 12;
/** The limit on an antialiased edge: a pixel that differs from one of its 8 neighbours in
 * Manim's frame. Cairo's scan converter (`cairo-tor-scan-converter.c`, `GRID_Y 15`) samples a
 * pixel row at 15 heights, so its coverage of a slanted edge is up to 16 from the exact area,
 * and up to 20 where strokes overlap (`ArcPolygon` draws its 3 arcs on its own stroke). aula
 * is within 11 of the exact coverage of Cairo's geometry. The measures are in #470:
 * https://github.com/lucasavila00/aula/issues/470#issuecomment-7363942320 */
const EDGE_PIXEL = 20;
/** How far the centre of a house-font box can be: the glyphs of another font move it a little. */
const FONT_CENTRE = 0.05;

/** Boxes the engine draws with its own fonts. A difference in size is documented. */
const DOCUMENTED_BOXES = new Set(["Text", "MathTex", "Tex", "Code", "DecimalNumber", "Integer"]);

/** The outputs of Manim's skia-pathops: compared as sets of curves. */
const BOOLEAN_OPS = new Set(["Union", "Intersection", "Difference", "Exclusion"]);

const PIXEL_NAMES = [
  "Square",
  "Rectangle",
  "Line",
  "Arc",
  "Triangle",
  "RegularPolygon",
  "Polygon",
  "Arrow",
  "Vector",
  "CurvedArrow",
  "RoundedRectangle",
  "Elbow",
  "DashedLine",
  "ArcBetweenPoints",
  "CubicBezier",
  "ScreenRectangle",
  "FullScreenRectangle",
  "Cross",
  "RightAngle",
  "DashedVMobject",
  "BackgroundRectangle",
  "ArrowTriangleTip",
  "ArrowTriangleFilledTip",
  "ArrowSquareTip",
  "ArrowSquareFilledTip",
  "StealthTip",
  "ArcPolygon",
  "TangentLine",
  "Angle",
  "Brace",
  "BraceBetweenPoints",
  "ArcBrace",
  "Cutout",
  "FunctionGraph",
  "NumberLine",
  "Point",
] as const;

interface ManimLeaf {
  points: [number, number][];
  fill: [number, number, number];
  fillOpacity: number;
  stroke: [number, number, number];
  strokeOpacity: number;
  strokeWidth: number;
  closed: boolean;
}

interface AnimFrame {
  n?: number;
  p0?: [number, number];
  strokeOpacity?: number;
  leaves?: number;
}

interface Box {
  center: [number, number];
  width: number;
  height: number;
}

interface Failed {
  error: string;
}

export interface ParityReport {
  stills: Record<string, ManimLeaf[] | Failed>;
  anims: Record<string, AnimFrame[] | Failed>;
  boxes: Record<string, Box | Failed>;
  rates: Record<string, number[]>;
  helpers: Record<string, number | number[]>;
}

const white = { color: m.WHITE };

function sq(dx = 0): m.Mobject {
  const mob = m.Square({ sideLength: 2, ...white });
  return dx === 0 ? mob : mob.shift([dx, 0]);
}

function stillOf(mob: m.Mobject): Leaf[] {
  const run = renderScene((s) => {
    s.add(mob);
    s.wait(1 / 15);
  });
  return run.trace[0] ?? [];
}

const layout = {
  0: [-1, 0] as [number, number],
  1: [1, 0] as [number, number],
  2: [0, 1] as [number, number],
};
const edges: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 0],
];

function stills(): Record<string, () => m.Mobject> {
  return {
    Square: () => sq(),
    Rectangle: () => m.Rectangle({ width: 4, height: 2, ...white }),
    Line: () => m.Line([-1, 0], [1, 0], white),
    Arc: () => m.Arc({ radius: 1, startAngle: 0, angle: Math.PI / 2, ...white }),
    Ellipse: () => m.Ellipse({ width: 2, height: 1, ...white }),
    Dot: () => m.Dot(m.ORIGIN, { radius: 0.08, ...white }),
    Triangle: () => m.Triangle(white),
    RegularPolygon: () => m.RegularPolygon(6, white),
    Polygon: () => m.Polygon([-1, 0], [1, 0], [0, 1], white),
    Arrow: () => m.Arrow([-1, 0], [1, 0], white),
    Circle: () => m.Circle({ radius: 1, ...white }),
    Annulus: () => m.Annulus(white),
    AnnularSector: () => m.AnnularSector(white),
    Sector: () => m.Sector(white),
    DoubleArrow: () => m.DoubleArrow(),
    Vector: () => m.Vector(m.RIGHT, white),
    CurvedArrow: () => m.CurvedArrow([-1, 0], [1, 0], white),
    CurvedDoubleArrow: () => m.CurvedDoubleArrow([-1, 0], [1, 0], white),
    RoundedRectangle: () => m.RoundedRectangle(white),
    Star: () => m.Star(5, white),
    RegularPolygram: () => m.RegularPolygram(5, white),
    Elbow: () => m.Elbow(white),
    DashedLine: () => m.DashedLine([-1, 0], [1, 0], white),
    ArcBetweenPoints: () => m.ArcBetweenPoints([-1, 0], [1, 0], white),
    CubicBezier: () => m.CubicBezier([0, 0], [1, 1], [2, -1], [3, 0], white),
    AnnotationDot: () => m.AnnotationDot(),
    ScreenRectangle: () => m.ScreenRectangle(white),
    FullScreenRectangle: () => m.FullScreenRectangle(white),
    VectorizedPoint: () => m.VectorizedPoint(),
    Polygram: () =>
      m.Polygram(
        [
          [-1, 0],
          [1, 0],
          [0, 1],
        ],
        white,
      ),
    ConvexHull: () => m.ConvexHull([-1, 0], [1, 0], [0, 1], [0.2, -0.5], [1, 1], white),
    Cross: () => m.Cross(undefined, white),
    RightAngle: () => m.RightAngle(m.Line(m.ORIGIN, m.RIGHT), m.Line(m.ORIGIN, m.UP), white),
    DashedVMobject: () => m.DashedVMobject(m.Line([-1, 0], [1, 0], white)),
    SurroundingRectangle: () => m.SurroundingRectangle(sq()),
    BackgroundRectangle: () => m.BackgroundRectangle(sq()),
    Union: () => m.Union(sq(-0.3), sq(0.3), white),
    ArrowTriangleTip: () => m.ArrowTriangleTip(white),
    ArrowTriangleFilledTip: () => m.ArrowTriangleFilledTip(white),
    ArrowCircleTip: () => m.ArrowCircleTip(white),
    ArrowCircleFilledTip: () => m.ArrowCircleFilledTip(white),
    ArrowSquareTip: () => m.ArrowSquareTip(white),
    ArrowSquareFilledTip: () => m.ArrowSquareFilledTip(white),
    StealthTip: () => m.StealthTip(white),
    ArcPolygon: () => m.ArcPolygon([-1, 0], [1, 0], [0, 1], white),
    ArcPolygonFromArcs: () =>
      m.ArcPolygonFromArcs(
        m.Arc({ radius: 1, startAngle: 0, angle: 1, ...white }),
        m.Arc({ radius: 1, startAngle: 2, angle: 1, ...white }),
        white,
      ),
    TangentialArc: () => m.TangentialArc(m.Line(m.ORIGIN, m.RIGHT), m.Line(m.ORIGIN, m.UP), 1, white),
    TangentLine: () => m.TangentLine(m.Arc({ radius: 1, ...white }), 0.25, white),
    Angle: () => m.Angle(m.Line(m.ORIGIN, m.RIGHT), m.Line(m.ORIGIN, m.UP), white),
    Brace: () => m.Brace(sq(), m.DOWN),
    BraceBetweenPoints: () => m.BraceBetweenPoints([-1, 0], [1, 0], m.UP),
    ArcBrace: () => m.ArcBrace(),
    Cutout: () => m.Cutout(sq(), m.Square({ sideLength: 1, ...white }).shift([0.2, 0]), white),
    Difference: () => m.Difference(sq(-0.3), sq(0.3), white),
    Intersection: () => m.Intersection(sq(-0.3), sq(0.3), white),
    Exclusion: () => m.Exclusion(sq(-0.3), sq(0.3), white),
    FunctionGraph: () => m.FunctionGraph((x) => x * x, { xRange: [-1, 1], ...white }),
    ParametricFunction: () => m.ParametricFunction((t) => [t, t * t], { tRange: [0, 1], ...white }),
    NumberLine: () => m.NumberLine({ xRange: [-2, 2, 1], ...white }),
    Axes: () => m.Axes({ xRange: [-2, 2, 1], yRange: [-2, 2, 1], ...white }),
    Underline: () => m.Underline(sq(), white),
    SampleSpace: () => m.SampleSpace(),
    Point: () => m.Point([1, 0], white),
    Graph: () => m.Graph([0, 1, 2], edges, { layout }),
    DiGraph: () => m.DiGraph([0, 1, 2], edges, { layout }),
    ArrowVectorField: () => m.ArrowVectorField((p) => p, { xRange: [-1, 1, 1], yRange: [-1, 1, 1] }),
    UnitInterval: () => m.UnitInterval(white),
    NumberPlane: () => m.NumberPlane({ xRange: [-2, 2, 1], yRange: [-2, 2, 1] }),
    shift: () => sq().shift(m.RIGHT),
    scale: () => sq().scale(0.5),
    rotate: () => sq().rotate(Math.PI / 2),
    nextTo: () => sq().nextTo(m.Square({ sideLength: 1, ...white }), m.UP),
    flip: () => sq().flip(m.UP),
  };
}

function side2(): m.Mobject {
  return sq();
}

function target(): m.Mobject {
  return sq().shift(m.RIGHT);
}

function playOf(draw: (s: m.Scene) => void): AnimFrame[] {
  return renderScene(draw).trace.map((frame) => {
    const leaf = frame[0];
    const p0 = leaf?.points[0];
    return leaf !== undefined && p0 !== undefined
      ? { n: leaf.points.length, p0, strokeOpacity: leaf.strokeOpacity }
      : { leaves: frame.length };
  });
}

function anims(): Record<string, () => AnimFrame[]> {
  return {
    Create: () => playOf((s) => s.play(m.Create(side2()), { runTime: 1 })),
    FadeOut: () => playOf((s) => s.play(m.FadeOut(side2()), { runTime: 1 })),
    Uncreate: () => playOf((s) => s.play(m.Uncreate(side2()), { runTime: 1 })),
    GrowFromCenter: () => playOf((s) => s.play(m.GrowFromCenter(side2()), { runTime: 1 })),
    Rotate: () => playOf((s) => s.play(m.Rotate(side2(), Math.PI / 2), { runTime: 1 })),
    FadeIn: () => playOf((s) => s.play(m.FadeIn(side2()), { runTime: 1 })),
    ShrinkToCenter: () =>
      playOf((s) => {
        const mob = side2();
        s.add(mob);
        s.play(m.ShrinkToCenter(mob), { runTime: 1 });
      }),
    ScaleInPlace: () =>
      playOf((s) => {
        const mob = side2();
        s.add(mob);
        s.play(m.ScaleInPlace(mob, 0.5), { runTime: 1 });
      }),
    Transform: () => playOf((s) => s.play(m.Transform(side2(), target()), { runTime: 1 })),
    ReplacementTransform: () => playOf((s) => s.play(m.ReplacementTransform(side2(), target()), { runTime: 1 })),
    SpinInFromNothing: () => playOf((s) => s.play(m.SpinInFromNothing(side2()), { runTime: 1 })),
    ClockwiseTransform: () => playOf((s) => s.play(m.ClockwiseTransform(side2(), target()), { runTime: 1 })),
    CounterclockwiseTransform: () =>
      playOf((s) => s.play(m.CounterclockwiseTransform(side2(), target()), { runTime: 1 })),
    GrowFromPoint: () => playOf((s) => s.play(m.GrowFromPoint(side2(), [1, 0]), { runTime: 1 })),
    ApplyMatrix: () =>
      playOf((s) =>
        s.play(
          m.ApplyMatrix(
            [
              [1, 0.5],
              [0, 1],
            ],
            side2(),
          ),
          { runTime: 1 },
        ),
      ),
    MoveToTarget: () =>
      playOf((s) => {
        const mob = side2();
        mob.generateTarget();
        mob.target?.shift(m.RIGHT);
        s.play(m.MoveToTarget(mob), { runTime: 1 });
      }),
    Restore: () =>
      playOf((s) => {
        const mob = side2();
        mob.saveState();
        mob.shift(m.RIGHT);
        s.play(m.Restore(mob), { runTime: 1 });
      }),
  };
}

function boxOf(mob: m.Mobject): Box {
  const center = mob.getCenter();
  return { center: [center[0], center[1]], width: mob.width, height: mob.height };
}

const samples = [0, 0.25, 0.5, 0.75, 1];

function nums(values: readonly (number | readonly number[])[]): number[] {
  return values.flatMap((value) => (typeof value === "number" ? [value] : [...value]));
}

function sampleAnim(anim: m.Animation, read: () => number[]): number[] {
  anim.begin();
  const out: number[] = [];
  for (let k = 0; k < 15; k++) {
    anim.interpolate((k + 1) / 15);
    out.push(...read());
  }
  return out;
}

/** The animations compared after the helpers. A centre is two numbers. */
function motionNumbers(): Record<string, number[]> {
  const square = m.Square();
  // oxlint-disable-next-line typescript/unbound-method -- ApplyMethod needs the bound method
  const apply = m.ApplyMethod(square.shift, m.RIGHT);
  apply.setRateFunc(m.linear);
  const moved = m.Square();
  const number = m.DecimalNumber(0);
  const src = m.VGroup(m.Square(), m.Square().shift(m.RIGHT).shift(m.RIGHT));
  const dst = m.VGroup(m.Circle().shift([3, 0]), m.Circle().shift([5, 0]));
  // The same scene with the rate t * t (#430): then once more at progress 0.5.
  const squaredSrc = m.VGroup(m.Square(), m.Square().shift(m.RIGHT).shift(m.RIGHT));
  const squaredDst = m.VGroup(m.Circle().shift([3, 0]), m.Circle().shift([5, 0]));
  const squared = m.FadeTransformPieces(squaredSrc, squaredDst, { rateFunc: (t) => t * t });
  const squaredCentres = (): number[] => [
    ...(squaredSrc.submobjects[0]?.getCenter() ?? []),
    ...(squaredSrc.submobjects[1]?.getCenter() ?? []),
  ];
  const squaredFrames = sampleAnim(squared, squaredCentres);
  squared.interpolate(0.5);
  squaredFrames.push(...squaredCentres());
  const dot = m.Square();
  // oxlint-disable-next-line typescript/unbound-method -- ApplyMethod needs the bound method
  const spinning = m.ApplyMethod(dot.shift, m.RIGHT);
  spinning.setRateFunc(m.linear);
  spinning.setRunTime(1);
  m.turnAnimationIntoUpdater(spinning);
  const updater: number[] = [];
  for (let i = 0; i < 16; i++) {
    dot.update(1 / 15);
    updater.push(...dot.getCenter(), dot.getUpdaters().length);
  }
  const held = m.Square();
  // oxlint-disable-next-line typescript/unbound-method -- ApplyMethod needs the bound method
  const waiting = m.ApplyMethod(held.shift, m.RIGHT);
  waiting.setRateFunc(m.linear);
  waiting.setRunTime(1);
  m.turnAnimationIntoUpdater(waiting, { delay: 0.2 });
  const delayed: number[] = [];
  for (let i = 0; i < 4; i++) {
    held.update(0.1);
    delayed.push(...held.getCenter());
  }
  const curve = m.VMobject().setPoints([
    [0, 0],
    [1, 1],
    [2, 1],
    [3, 0],
    [3, 0],
    [4, -1],
    [5, -1],
    [6, 0],
  ]);
  const parts = m.CurvesAsSubmobjects(curve);
  const tracker = m.ComplexValueTracker([1, 2]);
  tracker.incrementValue([0, 1]);
  const incremented = tracker.getValue();
  const set = tracker.setValue(3).getValue();
  return {
    applyMethod: sampleAnim(apply, () => [...square.getCenter()]),
    updateFromFunc: sampleAnim(
      m.UpdateFromFunc(moved, (mob) => mob.moveTo(m.RIGHT)),
      () => [...moved.getCenter()],
    ),
    changingDecimal: sampleAnim(
      m.ChangingDecimal(number, (a) => 10 * a, { rateFunc: m.linear }),
      () => [number.getValue()],
    ),
    fadePieces: sampleAnim(m.FadeTransformPieces(src, dst), () => [
      ...(src.submobjects[0]?.getCenter() ?? []),
      ...(src.submobjects[1]?.getCenter() ?? []),
    ]),
    fadePiecesSquared: squaredFrames,
    updater,
    updaterDelay: delayed,
    curves: parts.submobjects.flatMap((part) => part.getPoints().flat()),
    vgroup: [...m.Square().shift(m.LEFT).getCenter(), ...m.Circle().shift(m.RIGHT).getCenter()],
    complex: [...incremented, ...set],
  };
}

/** Centres of a point cloud: each drawn square's centre. */
function centres(mob: m.Mobject): number[][] {
  const out: number[][] = [];
  const take = (node: m.Mobject): void => {
    const points = node.getPoints();
    for (let i = 0; i + 15 < points.length; i += 16) {
      const a = points[i];
      const c = points[i + 8];
      if (a !== undefined && c !== undefined) out.push([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]);
    }
    for (const child of node.submobjects) take(child);
  };
  take(mob);
  return out;
}

function squish(fn: m.RateFunc, a?: number, b?: number): number[] {
  return samples.map((t) =>
    a === undefined || b === undefined ? m.squishRateFunc(fn)(t) : m.squishRateFunc(fn, a, b)(t),
  );
}

/** Helpers compared outside the first batch. A point is two numbers. */
function helperNumbers(): Record<string, number | number[]> {
  const cubic: m.Point[] = [
    [0, 0],
    [1, 2],
    [3, 1],
    [4, 0],
  ];
  const cubicB: m.Point[] = [
    [4, 0],
    [5, 2],
    [6, -1],
    [7, 0],
  ];
  const open: m.Point[] = [
    [0, 0],
    [1, 1],
    [2, 0],
    [3, 1],
  ];
  const closed: m.Point[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ];
  const on: m.Point = [2, 1.125];
  const start: m.Point[] = [
    [0, 0],
    [1, 0],
  ];
  const end: m.Point[] = [
    [0, 2],
    [2, 1],
  ];
  const pathAt = (path: m.PathFunc): number[] => nums([0, 0.5, 1].map((alpha) => nums(path(start, end, alpha))));
  const smoothOf = (anchors: readonly m.Point[]): number[] => {
    const [first, second] = m.getSmoothCubicBezierHandlePoints(anchors);
    return nums([...(first ?? []), ...(second ?? [])]);
  };
  return {
    squishLinear: squish(m.linear),
    squishSmooth: squish(m.smooth),
    squishWindow: squish(m.linear, 0.2, 0.8),
    squishEqual: [0.2, 0.5, 0.9].map((t) => m.squishRateFunc(m.linear, 0.5, 0.5)(t)),
    mul: m.mul([3, 4], 2),
    sigmoid: [-2, -1, 0, 1, 2].map((x) => m.sigmoid(x)),
    binaryHit: m.binarySearch((x) => x * x, 0.25, 0, 1) ?? Number.NaN,
    binaryMiss: m.binarySearch((x) => x * x, 4, 0, 1) === undefined ? 0 : 1,
    splitHalf: nums(m.splitBezier(cubic, 0.5)),
    splitThird: nums(m.splitBezier(cubic, 0.3)),
    subdivide2: nums(m.subdivideBezier(cubic, 2)),
    subdivide4: nums(m.subdivideBezier(cubic, 4)),
    remap3: nums(m.bezierRemap([cubic, cubicB], 3).map((curve) => nums(curve))),
    integerInterpolate: nums([
      ...[0, 0.25, 0.5, 1].map((alpha) => m.integerInterpolate(0, 10, alpha)),
      m.integerInterpolate(3, 7, 0.5),
    ]),
    midNumbers: m.mid(2, 8),
    midPoints: m.mid([0, 0], [2, 4]),
    inverseNumbers: m.inverseInterpolate(0, 10, 4),
    inversePoints: m.inverseInterpolate([0, 0], [2, 4], [1, 2]),
    matchInterpolate: m.matchInterpolate(0, 100, 0, 50, 10),
    smoothOpen: smoothOf(open),
    smoothClosed: smoothOf(closed),
    closedYes: m.isClosed(closed) ? 1 : 0,
    closedNo: m.isClosed(open) ? 1 : 0,
    proportionsOn: m.proportionsAlongBezierCurveForPoint(on, cubic),
    proportionsOff: [m.proportionsAlongBezierCurveForPoint([2, 5], cubic).length],
    liesOn: m.pointLiesOnBezier(on, cubic) ? 1 : 0,
    liesOff: m.pointLiesOnBezier([2, 5], cubic) ? 1 : 0,
    clockwise: pathAt(m.clockwisePath()),
    counterclockwise: pathAt(m.counterclockwisePath()),
    thick3: nums(m.thickDiagonal(3)),
    thick4: nums(m.thickDiagonal(4, 1)),
    compass4: nums(m.compassDirections()),
    compass3: nums(m.compassDirections(3, m.UP)),
    complexToR3: m.complexToR3([1, 2]),
    R3ToComplex: [...m.R3ToComplex([1, 2])],
    complexFunc: m.complexFuncToR3Func((z) => [z[0] * z[0] - z[1] * z[1], 2 * z[0] * z[1]])([1, 1]),
    centerOfMass: m.centerOfMass([
      [0, 0],
      [2, 0],
      [2, 2],
    ]),
    findIntersection: nums(
      m.findIntersection(
        [
          [0, 0],
          [1, 1],
        ],
        [
          [1, 0],
          [1, 1],
        ],
        [
          [0, 1],
          [0, 2],
        ],
        [
          [0, -1],
          [1, 0],
        ],
      ),
    ),
    lineIntersection: m.lineIntersection(
      [
        [0, 0],
        [2, 2],
      ],
      [
        [0, 2],
        [2, 0],
      ],
    ),
    windingSquare: m.getWindingNumber([
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ]),
    windingShifted: m.getWindingNumber([
      [3, 3],
      [2, 3],
      [2, 2],
      [3, 2],
    ]),
    directionCcw:
      m.shoelaceDirection([
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ]) === "CCW"
        ? 1
        : 0,
    directionCw:
      m.shoelaceDirection([
        [1, 1],
        [1, -1],
        [-1, -1],
        [-1, 1],
      ]) === "CW"
        ? 1
        : 0,
    bisectorAxis: nums(
      m.perpendicularBisector([
        [-1, 0],
        [1, 0],
      ]),
    ),
    bisectorDiagonal: nums(
      m.perpendicularBisector([
        [0, 0],
        [1, 1],
      ]),
    ),
    rgbBlue: m.colorToRgb(m.BLUE),
    rgbaBlue: m.colorToRgba(m.BLUE, 0.25),
    intRgbBlue: m.colorToIntRgb(m.BLUE),
    intRgbaBlue: m.colorToIntRgba(m.BLUE, 0.25),
    rgbHex: m.colorToRgb("#FF8800"),
    intRgbHex: m.colorToIntRgb("#FF8800"),
    rgbToColor: m.hexToRgb(m.rgbToColor([0.2, 0.4, 0.6])),
    rgbToHex: m.hexToRgb(m.rgbToHex([0.2, 0.4, 0.6])),
    hexToRgb: m.hexToRgb("#58C4DD"),
    ...cloudNumbers(),
    ...motionNumbers(),
  };
}

/** Point centres and the VectorField calls. A point is two numbers. */
function cloudNumbers(): Record<string, number | number[]> {
  const cloud = m.PointCloudDot({ center: [1, 0.5], radius: 0.4, density: 5, color: m.BLUE });
  const group = m.PGroup(
    m.Mobject1D({ density: 4 }).addLine([0, 0], [1, 0]),
    m.Mobject1D({ density: 4 }).addLine([0, 0], [0, 1]),
  );
  const field = m.VectorField(() => [1, 0]);
  const dot = m.Dot(m.ORIGIN);
  field.nudge(dot, 0.5, 1);
  const block = m.Square({ sideLength: 1 });
  field.nudge(block, 0.25, 2, true);
  const vary = m.VectorField((p) => [p[1], 0]);
  const moved = m.Dot([0, 1]);
  vary.nudge(moved, 0.4, 2);
  const colored = m.VectorField((p) => [p[0], 0]);
  const single = m.VectorField(() => m.RIGHT, { color: m.BLUE });
  const empty = m.Mobject2D();
  return {
    pmobject: nums(
      centres(
        m.PMobject({ color: m.WHITE }).addPoints([
          [0, 0],
          [1, 0],
          [0, 1],
        ]),
      ),
    ),
    line: nums(centres(m.Mobject1D({ density: 4 }).addLine([-1, 0], [1, 0]))),
    mobject2d: [centres(empty).length, empty.density],
    cloud: nums(centres(cloud)),
    cloudWidth: cloud.getStrokeWidth(),
    pgroup: nums(centres(group)),
    shiftFunc: m.VectorField.shiftFunc((p) => [p[0], 0], m.RIGHT)([2, 3]),
    scaleFunc: m.VectorField.scaleFunc((p) => [p[0], p[1]], 2)([1, 1]),
    colorOrigin: m.hexToRgb(colored.posToColor(m.ORIGIN)),
    colorRight: m.hexToRgb(colored.posToColor(m.RIGHT)),
    singleColor: m.hexToRgb(single.posToColor(m.UP)),
    nudgeCenter: [...dot.getCenter()],
    nudgePoints: nums(block.getPoints()),
    nudgeVary: [...moved.getCenter()],
  };
}

/** Every case, drawn through `renderScene` (rates and helpers are numbers). */
export function aulaReport(): ParityReport {
  const drawn: Record<string, Leaf[]> = {};
  for (const [name, make] of Object.entries(stills())) drawn[name] = stillOf(make());
  const played: Record<string, AnimFrame[]> = {};
  for (const [name, make] of Object.entries(anims())) played[name] = make();
  const rates: Record<string, (t: number) => number> = {
    linear: m.linear,
    smooth: m.smooth,
    rushInto: m.rushInto,
    rushFrom: m.rushFrom,
    slowInto: m.slowInto,
    doubleSmooth: m.doubleSmooth,
    thereAndBack: m.thereAndBack,
    thereAndBackWithPause: m.thereAndBackWithPause,
    smoothstep: m.smoothstep,
    smootherstep: m.smootherstep,
    smoothererstep: m.smoothererstep,
    runningStart: m.runningStart,
    wiggle: m.wiggle,
    lingering: m.lingering,
    exponentialDecay: m.exponentialDecay,
    easeInSine: m.easeInSine,
    easeOutSine: m.easeOutSine,
    easeInOutSine: m.easeInOutSine,
    easeInQuad: m.easeInQuad,
    easeInCubic: m.easeInCubic,
    easeInExpo: m.easeInExpo,
    easeInCirc: m.easeInCirc,
    easeInBack: m.easeInBack,
    easeInElastic: m.easeInElastic,
    easeInBounce: m.easeInBounce,
    easeOutBounce: m.easeOutBounce,
    easeInOutBounce: m.easeInOutBounce,
    easeInQuart: m.easeInQuart,
    easeOutQuart: m.easeOutQuart,
    easeInOutQuart: m.easeInOutQuart,
    easeInQuint: m.easeInQuint,
    easeOutQuint: m.easeOutQuint,
    easeInOutQuint: m.easeInOutQuint,
    easeInOutExpo: m.easeInOutExpo,
    easeOutCirc: m.easeOutCirc,
    easeInOutCirc: m.easeInOutCirc,
    easeOutBack: m.easeOutBack,
    easeInOutBack: m.easeInOutBack,
    easeOutElastic: m.easeOutElastic,
    easeInOutElastic: m.easeInOutElastic,
  };
  return {
    stills: drawn,
    anims: played,
    boxes: {
      Text: boxOf(m.Text("hello", white)),
      MathTex: boxOf(m.MathTex("x^2", white)),
      Tex: boxOf(m.Tex("hello", white)),
      Code: boxOf(m.Code({ codeString: "print(1)", language: "python" })),
      DecimalNumber: boxOf(m.DecimalNumber(3.5, white)),
      Integer: boxOf(m.Integer(12, white)),
    },
    rates: Object.fromEntries(Object.entries(rates).map(([name, fn]) => [name, samples.map((t) => fn(t))])),
    helpers: {
      rotateVector: m.rotateVector([1, 0], Math.PI / 2),
      angleOfVector: m.angleOfVector([1, 1]),
      normalize: m.normalize([3, 4]),
      midpoint: m.midpoint([-1, 0], [1, 2]),
      shoelace: m.shoelace([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]),
      ...helperNumbers(),
    },
  };
}

/** PNG of frame 0 of each pixel case, at 854×480. */
export function aulaPixels(): Record<string, Uint8Array> {
  const makers = stills();
  const out: Record<string, Uint8Array> = {};
  for (const name of PIXEL_NAMES) {
    const make = makers[name];
    if (make === undefined) continue;
    const run = renderScene((s) => {
      s.add(make());
      s.wait(1 / 15);
    });
    out[name] = framePng(run.lottie, 0);
  }
  return out;
}

function failed(value: unknown): value is Failed {
  return typeof value === "object" && value !== null && "error" in value;
}

function delta(a: number, b: number): number {
  return Math.abs(a - b);
}

function pointDelta(a: readonly number[], b: readonly number[]): number {
  return Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0));
}

/** True when every point on one side has a match on the other, in any order. */
function samePoints(aula: Leaf[], manim: ManimLeaf[]): boolean {
  const left = aula.flatMap((leaf) => leaf.points);
  const right = manim.flatMap((leaf) => leaf.points);
  if (left.length !== right.length) return false;
  const used = right.map(() => false);
  for (const point of left) {
    const at = right.findIndex((other, i) => !used[i] && pointDelta(point, other) <= TRACE);
    if (at < 0) return false;
    used[at] = true;
  }
  return true;
}

/** The cubics of the leaves, four points each, without the curves of length zero. */
function curves(leaves: readonly { points: readonly (readonly number[])[] }[]): (readonly number[])[][] {
  const out: (readonly number[])[][] = [];
  for (const leaf of leaves) {
    for (let i = 0; i + 3 < leaf.points.length; i += 4) {
      const curve = leaf.points.slice(i, i + 4);
      const first = curve[0] ?? [];
      if (curve.some((point) => pointDelta(point, first) > TRACE)) out.push(curve);
    }
  }
  return out;
}

/** True when every curve on one side has a match on the other, in any order. */
function sameCurves(aula: Leaf[], manim: ManimLeaf[]): boolean {
  const left = curves(aula);
  const right = curves(manim);
  if (left.length !== right.length) return false;
  const used = right.map(() => false);
  for (const curve of left) {
    const at = right.findIndex(
      (other, i) => !used[i] && curve.every((point, k) => pointDelta(point, other[k] ?? []) <= TRACE),
    );
    if (at < 0) return false;
    used[at] = true;
  }
  return true;
}

/** A colour channel: a difference within one byte is 0. */
function channelDelta(a: number, b: number): number {
  const d = delta(a, b);
  return d <= BYTE + 1e-9 ? 0 : d;
}

function leafDelta(aula: Leaf, manim: ManimLeaf, orderFree: boolean): number {
  let worst = 0;
  if (!orderFree) {
    const n = Math.max(aula.points.length, manim.points.length);
    if (aula.points.length !== manim.points.length) return 1;
    for (let i = 0; i < n; i++) worst = Math.max(worst, pointDelta(aula.points[i] ?? [], manim.points[i] ?? []));
  }
  for (let channel = 0; channel < 3; channel++) {
    const fillGone = aula.fillOpacity <= TRACE && manim.fillOpacity <= TRACE;
    const fill = aula.fill[channel];
    const theirFill = manim.fill[channel];
    const stroke = aula.stroke[channel];
    const theirStroke = manim.stroke[channel];
    if (!fillGone && fill !== undefined && theirFill !== undefined) {
      worst = Math.max(worst, channelDelta(fill, theirFill));
    }
    if (stroke !== undefined && theirStroke !== undefined) worst = Math.max(worst, channelDelta(stroke, theirStroke));
  }
  worst = Math.max(worst, delta(aula.fillOpacity, manim.fillOpacity));
  worst = Math.max(worst, delta(aula.strokeOpacity, manim.strokeOpacity));
  worst = Math.max(worst, delta(aula.strokeWidth, manim.strokeWidth));
  if (aula.closed !== manim.closed) worst = Math.max(worst, 1);
  return worst;
}

/** Point: the centre of aula's square against Manim's one point, and the square's fill
 * against the point's colour. The size of the square is a pixel case. */
function pointMiss(aula: Leaf[], manim: ManimLeaf[]): number {
  const leaf = aula[0];
  const point = manim[0];
  if (aula.length !== 1 || manim.length !== 1 || leaf === undefined || point === undefined) return 1;
  const xs = leaf.points.map((p) => p[0]);
  const ys = leaf.points.map((p) => p[1]);
  const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  let worst = pointDelta(centre, point.points[0] ?? []);
  for (let channel = 0; channel < 3; channel++) {
    worst = Math.max(worst, channelDelta(leaf.fill[channel] ?? 0, point.stroke[channel] ?? 0));
  }
  return Math.max(worst, delta(leaf.fillOpacity, point.strokeOpacity));
}

function stillMisses(aula: ParityReport, manim: ParityReport): string[] {
  const out: string[] = [];
  for (const [name, theirs] of Object.entries(manim.stills)) {
    const ours = aula.stills[name];
    if (ours === undefined) {
      out.push(`${name}: aula has no still`);
      continue;
    }
    if (failed(ours) || failed(theirs)) {
      out.push(`${name}: ${failed(ours) ? ours.error : ""} ${failed(theirs) ? theirs.error : ""}`.trim());
      continue;
    }
    if (name === "ConvexHull") {
      if (!samePoints(ours, theirs)) out.push(`${name}: corners differ`);
      continue;
    }
    if (name === "Point") {
      const miss = pointMiss(ours, theirs);
      if (miss > TRACE) out.push(`${name}: ${miss.toExponential(2)}`);
      continue;
    }
    if (ours.length !== theirs.length) {
      out.push(`${name}: ${String(ours.length)} leaves, Manim ${String(theirs.length)}`);
      continue;
    }
    const orderFree = BOOLEAN_OPS.has(name);
    if (orderFree && !sameCurves(ours, theirs)) {
      out.push(`${name}: curves differ`);
      continue;
    }
    let worst = 0;
    ours.forEach((leaf, i) => {
      const other = theirs[i];
      if (other !== undefined) worst = Math.max(worst, leafDelta(leaf, other, orderFree));
    });
    if (worst > TRACE) out.push(`${name}: ${worst.toExponential(2)}`);
  }
  return out;
}

function animMisses(aula: ParityReport, manim: ParityReport): string[] {
  const out: string[] = [];
  for (const [name, theirs] of Object.entries(manim.anims)) {
    const ours = aula.anims[name];
    if (ours === undefined || failed(ours) || failed(theirs)) {
      out.push(`${name}: missing animation`);
      continue;
    }
    if (ours.length !== theirs.length) {
      out.push(`${name}: ${String(ours.length)} frames, Manim ${String(theirs.length)}`);
      continue;
    }
    let worst = 0;
    ours.forEach((frame, i) => {
      const other = theirs[i];
      if (other === undefined) return;
      // Removed on both sides, or gone in Manim (no opacity) and removed in aula.
      if (frame.p0 === undefined && other.p0 === undefined) {
        if (frame.leaves !== other.leaves) worst = 1;
        return;
      }
      const removed = frame.p0 === undefined && (other.strokeOpacity ?? 1) <= TRACE;
      if (removed) return;
      if (frame.p0 === undefined || other.p0 === undefined) {
        worst = 1;
        return;
      }
      worst = Math.max(worst, pointDelta(frame.p0, other.p0));
      if (frame.n !== other.n) worst = Math.max(worst, 1);
      worst = Math.max(worst, delta(frame.strokeOpacity ?? 0, other.strokeOpacity ?? 0));
    });
    if (worst > TRACE) out.push(`${name}: ${worst.toExponential(2)}`);
  }
  return out;
}

function boxMisses(aula: ParityReport, manim: ParityReport): string[] {
  const out: string[] = [];
  for (const [name, theirs] of Object.entries(manim.boxes)) {
    const ours = aula.boxes[name];
    if (ours === undefined || failed(ours) || failed(theirs)) {
      out.push(`${name}: missing box`);
      continue;
    }
    if (DOCUMENTED_BOXES.has(name)) {
      const moved = pointDelta(ours.center, theirs.center);
      if (moved > FONT_CENTRE) out.push(`${name}: centre ${moved.toExponential(2)}`);
      continue;
    }
    const worst = Math.max(
      pointDelta(ours.center, theirs.center),
      delta(ours.width, theirs.width),
      delta(ours.height, theirs.height),
    );
    if (worst > TRACE) out.push(`${name}: box ${worst.toExponential(2)}`);
  }
  return out;
}

function numberMisses(aula: ParityReport, manim: ParityReport): string[] {
  const out: string[] = [];
  for (const [name, theirs] of Object.entries(manim.rates)) {
    const ours = aula.rates[name];
    if (ours === undefined) {
      out.push(`${name}: no rate`);
      continue;
    }
    let worst = 0;
    theirs.forEach((value, i) => {
      worst = Math.max(worst, delta(ours[i] ?? 0, value));
    });
    if (worst > TRACE) out.push(`${name}: ${worst.toExponential(2)}`);
  }
  for (const [name, theirs] of Object.entries(manim.helpers)) {
    const ours = aula.helpers[name];
    const left = Array.isArray(ours) ? ours : [ours ?? Number.NaN];
    const right = Array.isArray(theirs) ? theirs : [theirs];
    if (left.length !== right.length) {
      out.push(`${name}: ${String(left.length)} numbers, Manim ${String(right.length)}`);
      continue;
    }
    let worst = 0;
    right.forEach((value, i) => {
      worst = Math.max(worst, delta(left[i] ?? 0, value));
    });
    if (worst > TRACE) out.push(`${name}: ${worst.toExponential(2)}`);
  }
  return out;
}

/** Names whose trace, box or number is farther than 1e-3. */
export function misses(aula: ParityReport, manim: ParityReport): string[] {
  return [
    ...stillMisses(aula, manim),
    ...animMisses(aula, manim),
    ...boxMisses(aula, manim),
    ...numberMisses(aula, manim),
  ];
}

export interface Bitmap {
  width: number;
  height: number;
  rgba: Uint8Array;
}

function u32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) << 24) | ((bytes[at + 1] ?? 0) << 16) | ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** 8-bit RGB or RGBA PNG to straight pixels. Enough for the 854×480 stills. */
function decodePng(png: Uint8Array): Bitmap {
  let at = 8;
  let width = 0;
  let height = 0;
  let color = 0;
  const idat: Uint8Array[] = [];
  while (at + 8 <= png.length) {
    const length = u32(png, at);
    const kind = String.fromCharCode(png[at + 4] ?? 0, png[at + 5] ?? 0, png[at + 6] ?? 0, png[at + 7] ?? 0);
    const data = png.subarray(at + 8, at + 8 + length);
    if (kind === "IHDR") {
      width = u32(data, 0);
      height = u32(data, 4);
      color = data[9] ?? 0;
    } else if (kind === "IDAT") idat.push(data);
    else if (kind === "IEND") break;
    at += 12 + length;
  }
  const channels = color === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rgba = new Uint8Array(width * height * 4);
  let src = 0;
  const prior = new Uint8Array(stride);
  const row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[src] ?? 0;
    src += 1;
    for (let i = 0; i < stride; i++) {
      const value = raw[src] ?? 0;
      src += 1;
      const left = i >= channels ? (row[i - channels] ?? 0) : 0;
      const up = prior[i] ?? 0;
      const ul = i >= channels ? (prior[i - channels] ?? 0) : 0;
      if (filter === 1) row[i] = (value + left) & 255;
      else if (filter === 2) row[i] = (value + up) & 255;
      else if (filter === 3) row[i] = (value + Math.floor((left + up) / 2)) & 255;
      else if (filter === 4) row[i] = (value + paeth(left, up, ul)) & 255;
      else row[i] = value;
    }
    for (let x = 0; x < width; x++) {
      const i = x * channels;
      const o = (y * width + x) * 4;
      rgba[o] = row[i] ?? 0;
      rgba[o + 1] = row[i + 1] ?? 0;
      rgba[o + 2] = row[i + 2] ?? 0;
      rgba[o + 3] = channels === 4 ? (row[i + 3] ?? 255) : 255;
    }
    prior.set(row);
  }
  return { width, height, rgba };
}

/** True when pixel `i` of `image` differs from one of its 8 neighbours in a colour channel. */
function onEdge(image: Bitmap, i: number): boolean {
  const [x, y] = [i % image.width, Math.floor(i / image.width)];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const [nx, ny] = [x + dx, y + dy];
      if (nx < 0 || ny < 0 || nx >= image.width || ny >= image.height) continue;
      const j = ny * image.width + nx;
      for (let c = 0; c < 3; c++) if (image.rgba[i * 4 + c] !== image.rgba[j * 4 + c]) return true;
    }
  }
  return false;
}

/** The worst colour channel delta, and how many pixels are past their limit: 12, or 20 on an
 * antialiased edge of Manim's frame (`EDGE_PIXEL`). A pixel counts once. */
export function bitmapMiss(aula: Bitmap, manim: Bitmap): { worst: number; count: number } {
  if (aula.width !== manim.width || aula.height !== manim.height) return { worst: 255, count: 1 };
  let worst = 0;
  let count = 0;
  for (let i = 0; i < aula.width * aula.height; i++) {
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, delta(aula.rgba[i * 4 + c] ?? 0, manim.rgba[i * 4 + c] ?? 0));
    worst = Math.max(worst, d);
    if (d > PIXEL && (d > EDGE_PIXEL || !onEdge(manim, i))) count += 1;
  }
  return { worst, count };
}

/** `bitmapMiss` of two PNG files. */
export function pixelMiss(aula: Uint8Array, manim: Uint8Array): { worst: number; count: number } {
  return bitmapMiss(decodePng(aula), decodePng(manim));
}

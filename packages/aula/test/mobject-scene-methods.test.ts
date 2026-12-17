// The Mobject and Scene methods and options of Manim CE that #181 adds: m.Mobject(), tree and
// point methods, placing options, colours, z-index, updaters, alignment for interpolate, and
// the scene's foreground, replace, clear and updaters.
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, renderChapter, say, videoRun } from "../src/index.ts";
import {
  estimateNarration,
  getG2pMemoized,
  KIND,
  LAYER,
  narrationScript,
  sceneInfo,
  sceneLayers,
  SLOT,
} from "aula-engine";
import { resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const theme: m.ThemePart = {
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

/** Draws a chapter with `move` as its one move, and gives its scene. */
async function runMove(move: (s: m.Scene) => void): Promise<Uint8Array> {
  // The card is a scene outside a chapter: Manim's run times hold there.
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "methods",
      music: false,
      title: say`Methods`,
      theme: m.mergeTheme(theme, { picture: { card: move } }),
      chapters: [],
    }),
  );
  const narration = estimateNarration(engine, narrationScript(engine, project, [])[0] ?? [], "en");
  const render = renderChapter(project, 0, { narration });
  if (!render.ok || render.value == null) throw new Error(render.diagnostics.map((d) => d.message).join("\n"));
  return render.value.scene;
}

const round = (p: readonly number[]) => p.map((x) => Number(x.toFixed(3)));

test("m.Mobject() is an empty Mobject, and instanceof works for every node", async () => {
  await using run = await videoRun(await nodeEngine());
  const empty = m.Mobject({ name: "box", zIndex: 2 });
  expect(empty instanceof m.Mobject).toBe(true);
  expect(m.Circle() instanceof m.Mobject).toBe(true);
  expect([empty.name, empty.zIndex, empty.hasNoPoints(), empty.length]).toMatchInlineSnapshot(`
    [
      "box",
      2,
      true,
      0,
    ]
  `);
  expect(empty.copy().name).toBe("box");
});

test("tree methods: insert, addToBack, sort, invert, shuffle, split", async () => {
  await using run = await videoRun(await nodeEngine());
  const [a, b, c] = [m.Square().shift([2, 0]), m.Circle().shift([-2, 0]), m.Triangle()];
  const name = (x: m.Mobject) => (x === a ? "a" : x === b ? "b" : x === c ? "c" : "?");
  const g = m.VGroup(a, b);
  const orders: string[][] = [];
  g.insert(1, c);
  orders.push(g.submobjects.map(name));
  g.addToBack(b);
  orders.push(g.submobjects.map(name));
  g.sort();
  orders.push(g.submobjects.map(name));
  g.sort((p) => p[0], { submobFunc: (x) => -x.getX() });
  orders.push(g.submobjects.map(name));
  g.invert();
  orders.push(g.submobjects.map(name));
  g.shuffle();
  orders.push(g.submobjects.map(name).toSorted());
  orders.push(a.split().map(name));
  expect(orders).toMatchInlineSnapshot(`
    [
      [
        "a",
        "c",
        "b",
      ],
      [
        "b",
        "a",
        "c",
      ],
      [
        "b",
        "c",
        "a",
      ],
      [
        "a",
        "c",
        "b",
      ],
      [
        "b",
        "c",
        "a",
      ],
      [
        "a",
        "b",
        "c",
      ],
      [
        "a",
      ],
    ]
  `);
});

test("points: all points, boundary, extremum, center of mass, pieces, proportion", async () => {
  await using run = await videoRun(await nodeEngine());
  const line = m.Line([0, 0], [4, 0]);
  const square = m.Square({ sideLength: 2 });
  const g = m.VGroup(line, square);
  expect({
    all: g.getAllPoints().length,
    num: line.getNumPoints(),
    left: g.getExtremumAlongDim({ dim: 0, key: -1 }),
    top: g.getCoord(1, m.UP),
    xAtRight: square.getX(m.RIGHT),
    mass: round(square.getCenterOfMass()),
    boundary: round(square.getBoundaryPoint(m.UR)),
    mid: round(line.getMidpoint()),
    pieces: line.getPieces(4).submobjects.map((p) => round(p.getStart())),
    proportion: Number(line.proportionFromPoint([1, 0]).toFixed(3)),
    reduce: g.reduceAcrossDimension((v) => Math.max(...v), 0),
    length: g.lengthOverDim(0),
  }).toMatchInlineSnapshot(`
    {
      "all": 20,
      "boundary": [
        1,
        1,
      ],
      "left": -1,
      "length": 5,
      "mass": [
        0,
        -0,
      ],
      "mid": [
        2,
        0,
      ],
      "num": 4,
      "pieces": [
        [
          0,
          0,
        ],
        [
          1,
          0,
        ],
        [
          2,
          0,
        ],
        [
          3,
          0,
        ],
      ],
      "proportion": 0.25,
      "reduce": 4,
      "top": 1,
      "xAtRight": 1,
    }
  `);
  expect(() => line.proportionFromPoint([1, 1])).toThrow("not on the path");
});

test("placing options: nextTo a submobject, coorMask, alignOnBorder, shiftOntoScreen, surround", async () => {
  await using run = await videoRun(await nodeEngine());
  const row = m.VGroup(m.Square({ sideLength: 1 }), m.Square({ sideLength: 1 })).arrange(m.RIGHT, { buff: 1 });
  const dot = m
    .VGroup(m.Dot(), m.Dot())
    .arrange(m.RIGHT, { buff: 3 })
    .nextTo(row, m.UP, { indexOfSubmobjectToAlign: 1, buff: 0 })[1];
  const masked = m.Dot([0, 3]).moveTo([2, 2], { coorMask: [1, 0] });
  const border = m.Square({ sideLength: 1 }).alignOnBorder(m.UR, 0);
  const off = m.Square({ sideLength: 1 }).shift([20, 0]);
  const wasOff = off.isOffScreen();
  off.shiftOntoScreen();
  const ring = m.Square({ sideLength: 1 }).surround(m.Square({ sideLength: 2 }), { buff: 0.5 });
  expect({
    dot: round(dot?.getCenter() ?? [9, 9]),
    masked: round(masked.getCenter()),
    border: round(border.getCorner(m.UR)),
    wasOff,
    right: Number(off.right().toFixed(3)),
    ring: Number(ring.width.toFixed(3)),
  }).toMatchInlineSnapshot(`
    {
      "border": [
        7.111,
        4,
      ],
      "dot": [
        1,
        0.58,
      ],
      "masked": [
        2,
        3,
      ],
      "right": 6.611,
      "ring": 2.5,
      "wasOff": true,
    }
  `);
});

test("arrangeInGrid: alignments, sizes and flow order", async () => {
  await using run = await videoRun(await nodeEngine());
  const boxes = m.VGroup(...[0.5, 1, 0.5, 1].map((s) => m.Square({ sideLength: s })));
  boxes.arrangeInGrid({
    cols: 2,
    buff: [0.2, 0.4],
    colAlignments: "lr",
    rowHeights: [1.5, undefined],
    flowOrder: "dr",
  });
  expect(boxes.submobjects.map((b) => round(b.getCenter()))).toMatchInlineSnapshot(`
    [
      [
        -0.85,
        0.95,
      ],
      [
        -0.6,
        -0.7,
      ],
      [
        0.85,
        0.95,
      ],
      [
        0.6,
        -0.7,
      ],
    ]
  `);
  expect(() => boxes.arrangeInGrid({ rows: 1, cols: 1 })).toThrow("too few cells");
});

test("transforms: flip, applyMatrix, stretch about a point, rescaleToFit, match sizes and coordinates", async () => {
  await using run = await videoRun(await nodeEngine());
  const tri = m.Polygon([0, 0], [2, 0], [0, 1]);
  const flipped = tri.copy().flip(m.UP);
  const sheared = m.Square({ sideLength: 2 }).applyMatrix([
    [1, 1],
    [0, 1],
  ]);
  const stretched = m.Square({ sideLength: 2 }).stretch(2, 0, { aboutPoint: [1, 0] });
  const fitted = m.Circle().rescaleToFit(4, 1);
  const matched = m
    .Square({ sideLength: 1 })
    .matchWidth(m.Rectangle({ width: 3, height: 1 }))
    .matchX(m.Dot([5, 0]));
  const turned = m.Square({ sideLength: 2 }).rotate(m.PI / 2, { aboutEdge: m.DL });
  expect({
    flipped: flipped
      .getPoints()
      .filter((_, i) => i % 4 === 0)
      .map(round),
    sheared: [sheared.width, sheared.height].map((x) => Number(x.toFixed(3))),
    stretched: round(stretched.getCorner(m.DL)),
    fitted: Number(fitted.height.toFixed(3)),
    matched: [matched.width, matched.getX()].map((x) => Number(x.toFixed(3))),
    turned: round(turned.getCenter()),
  }).toMatchInlineSnapshot(`
    {
      "fitted": 4,
      "flipped": [
        [
          2,
          0,
        ],
        [
          0,
          0,
        ],
        [
          2,
          1,
        ],
      ],
      "matched": [
        3,
        5,
      ],
      "sheared": [
        4,
        2,
      ],
      "stretched": [
        -3,
        -1,
      ],
      "turned": [
        -2,
        0,
      ],
    }
  `);
});

test("colours: setColor of the node only, gradients, fadeTo, getColor, interpolateColor", async () => {
  await using run = await videoRun(await nodeEngine());
  const g = m.VGroup(m.Square(), m.Square(), m.Square());
  g.setColorByGradient("#FF0000", "#0000FF");
  const gradient = g.submobjects.map((x) => x.getColor());
  const parent = m.Square().add(m.Circle());
  parent.setColor("#00FF00", { family: false });
  const own = [parent.getColor(), parent[1]?.getColor()];
  const faded = m.Square({ color: "#000000" }).fadeTo("#FFFFFF", 0.5).getColor();
  const mixed = m.Square().interpolateColor(m.Square({ color: "#FF0000" }), m.Square({ color: "#0000FF" }), 0.5);
  const radial = m.VGroup(m.Dot([0, 0]), m.Dot([2, 0])).setColorsByRadialGradient({ center: [0, 0], radius: 2 });
  expect({
    gradient,
    own,
    faded,
    mixed: mixed.getColor(),
    radial: radial.submobjects.map((x) => x.getColor()),
    fill: m.Dot().getColor(),
  }).toMatchInlineSnapshot(`
    {
      "faded": "#7F7F7F",
      "fill": "#FFFFFF",
      "gradient": [
        "#FF0000",
        "#7F007F",
        "#0000FF",
      ],
      "mixed": "#7F007F",
      "own": [
        "#00FF00",
        "#FC6255",
      ],
      "radial": [
        "#FFFFFF",
        "#000000",
      ],
    }
  `);
});

test("updaters: index, getUpdaters, time-based updaters, matchUpdaters, recursive and always", async () => {
  await using run = await videoRun(await nodeEngine());
  const calls: string[] = [];
  const first = () => {
    calls.push("first");
  };
  const second = (_m: m.Mobject, dt: number) => {
    calls.push(`second ${String(dt)}`);
  };
  const parent = m.Square();
  const child = m.Circle();
  parent.add(child);
  parent.addUpdater(second);
  parent.addUpdater(first, { index: 0 });
  child.addUpdater(() => {
    calls.push("child");
  });
  parent.update(1, { recursive: false });
  parent.update(2);
  const copy = m.Dot().matchUpdaters(parent);
  const target = m.Dot([3, 3]);
  const follower = m.Dot();
  follower.always.moveTo(target);
  target.shift([1, 0]);
  follower.update();
  expect({
    calls,
    own: parent.getUpdaters().length,
    family: parent.getFamilyUpdaters().length,
    timeBased: parent.getTimeBasedUpdaters().length,
    hasTimeBased: [parent.hasTimeBasedUpdater(), child.hasTimeBasedUpdater()],
    copied: copy.getUpdaters().length,
    follower: round(follower.getCenter()),
  }).toMatchInlineSnapshot(`
    {
      "calls": [
        "first",
        "second 1",
        "first",
        "second 2",
        "child",
      ],
      "copied": 2,
      "family": 3,
      "follower": [
        4,
        3,
      ],
      "hasTimeBased": [
        true,
        false,
      ],
      "own": 2,
      "timeBased": 1,
    }
  `);
  parent.clearUpdaters({ recursive: false });
  expect([parent.getUpdaters().length, child.getUpdaters().length]).toEqual([0, 1]);
});

test("alignData and interpolate morph two paths by hand", async () => {
  await using run = await videoRun(await nodeEngine());
  const a = m.Line([-1, 0], [1, 0]);
  const b = m.Square({ sideLength: 2 });
  const mid = a.copy();
  a.alignData(b);
  mid.alignData(b);
  mid.interpolate(a, b, 0.5);
  expect({ points: [a.getNumPoints(), b.getNumPoints(), mid.getNumPoints()], width: Number(mid.width.toFixed(3)) })
    .toMatchInlineSnapshot(`
      {
        "points": [
          16,
          16,
          16,
        ],
        "width": 1.75,
      }
    `);
  expect(() => m.Line().interpolate(m.Line(), m.Square(), 0.5)).toThrow("the mobjects have 4 and 16 points");
});

test("become with matchHeight and matchCenter, matchPoints, and set", async () => {
  await using run = await videoRun(await nodeEngine());
  const box = m.Square({ sideLength: 2 }).shift([3, 0]);
  box.become(m.Circle({ radius: 3 }), { matchHeight: true, matchCenter: true });
  const kept = m.Square({ color: "#FF0000" }).matchPoints(m.Circle());
  const sized = m.Square().set({ width: 4, zIndex: 3 });
  expect({
    box: [box.height, box.getX()].map((x) => Number(x.toFixed(3))),
    kept: [kept.getColor(), kept.getNumPoints()],
    sized: [sized.width, sized.zIndex],
  }).toMatchInlineSnapshot(`
    {
      "box": [
        2,
        3,
      ],
      "kept": [
        "#FF0000",
        32,
      ],
      "sized": [
        4,
        3,
      ],
    }
  `);
});

/** The pure red or blue fills of the layers of the scene, top first: the fill colour of the first
 * segment of each layer that fills. */
function layerFills(scene: Uint8Array): string[] {
  const { floats } = sceneInfo(scene);
  return sceneLayers(scene)
    .flatMap((l) => l.segments.slice(0, 1))
    .flatMap((s) => {
      if (s.kind !== KIND.RAW) return (s.paint[3] ?? 0) > 0 ? [s.paint.slice(0, 3).join()] : [];
      if ((s.flags & LAYER.FILL) === 0) return [];
      const at = s.tracks[SLOT.FILL_COLOR]?.[0]?.value ?? 0;
      return [[floats[at], floats[at + 1], floats[at + 2]].join()];
    })
    .map((c) => (c === "1,0,0" ? "red" : c === "0,0,1" ? "blue" : ""))
    .filter((c) => c !== "")
    .toReversed();
}

test("setZIndex draws a higher index on top, also when it was added first", async () => {
  await using run = await videoRun(await nodeEngine());
  const scene = await runMove((s) => {
    const red = m.Square({ fillColor: "#FF0000", fillOpacity: 1, strokeWidth: 0 }).setZIndex(1);
    const blue = m.Circle({ fillColor: "#0000FF", fillOpacity: 1, strokeWidth: 0 });
    s.add(red, blue);
    s.wait(0.2);
  });
  expect(layerFills(scene)).toMatchInlineSnapshot(`
    [
      "red",
      "blue",
    ]
  `);
});

test("the scene: foreground, replace, clear, top-level mobjects and updaters", async () => {
  await using run = await videoRun(await nodeEngine());
  const seen: Record<string, unknown> = {};
  await runMove((s) => {
    const [a, b, c] = [m.Square(), m.Circle(), m.Triangle()];
    const name = (x: m.Mobject) => (x === a ? "a" : x === b ? "b" : x === c ? "c" : "?");
    s.addForegroundMobject(a);
    s.add(b, c);
    seen.foreground = s.getTopLevelMobjects().map(name);
    s.removeForegroundMobject(a);
    s.add(b);
    seen.after = s.getTopLevelMobjects().map(name);
    const d = m.Dot();
    s.replace(c, d);
    seen.replaced = s.getTopLevelMobjects().map((x) => (x === d ? "d" : name(x)));
    let time = 0;
    const tick = (dt: number) => {
      time += dt;
    };
    s.addUpdater(tick);
    seen.should = s.shouldUpdateMobjects();
    s.wait(0.4);
    s.removeUpdater(tick);
    s.pause(0.2);
    seen.time = Number(time.toFixed(3));
    seen.family = s.getMobjectFamilyMembers().length;
    s.clear();
    seen.cleared = s.getTopLevelMobjects().length;
    expect(() => {
      s.replace(c, d);
    }).toThrow(
      expect.objectContaining({
        payload: expect.objectContaining({ message: "s.replace: the old Mobject is not on the stage" }),
      }),
    );
  });
  expect(seen).toMatchInlineSnapshot(`
    {
      "after": [
        "c",
        "a",
        "b",
      ],
      "cleared": 0,
      "family": 3,
      "foreground": [
        "b",
        "c",
        "a",
      ],
      "replaced": [
        "d",
        "a",
        "b",
      ],
      "should": true,
      "time": 0.4,
    }
  `);
});

test("alignOnBorder with no buff is alignOnBorder with MED_LARGE_BUFF", async () => {
  await using run = await videoRun(await nodeEngine());
  const omitted = m.Square({ sideLength: 1 }).alignOnBorder(m.UR);
  const explicit = m.Square({ sideLength: 1 }).alignOnBorder(m.UR, m.MED_LARGE_BUFF);
  expect(omitted.getCorner(m.UR)).toEqual(explicit.getCorner(m.UR));
  expect(omitted.getCenter()).toEqual(explicit.getCenter());
});

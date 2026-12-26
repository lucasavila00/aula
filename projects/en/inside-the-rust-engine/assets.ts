// The objects that only Inside the Rust Engine has. The others come from `example-kit/request-video` and
// `example-kit/chapter-video`. The `storyboard` of index.ts gives the meaning of each one, and asset-examples.ts draws
// all of them in one picture. Nothing here is added to a scene: a move does it.
import { m } from "@beff/aula";
import { CODE, ENGINE } from "example-kit/chapter-video";
import { earth, GREY, INK, INSIDE, moon, panel, type Panel, sun } from "example-kit/request-video";

import brushSvg from "./pictures/brush.svg";
import labelEarthSvg from "./pictures/label-earth.svg";
import labelMoonSvg from "./pictures/label-moon.svg";
import moonFullSvg from "./pictures/moon-full.svg";

/** Red: a finding or an error, always with a cross. */
export const WRONG = "#E4635D";

/** The things of the example picture, in the order of drawing. */
const THINGS = ["sun", "orbit", "earth", "moon"] as const;
export type Thing = (typeof THINGS)[number];

/** A tile of the tree. */
const tile = (size: number, content: m.Mobject): m.Mobject =>
  m.VGroup(
    m
      .RoundedRectangle({ width: size, height: size, cornerRadius: size * 0.16 })
      .setStroke(ENGINE, { width: 4 })
      .setFill("#241F3A", { opacity: 1 }),
    content,
  );

/** One leaf of the tree: a tile with the thing that it holds. */
export function leaf(thing: Thing, size: number): m.Mobject {
  const shown = {
    sun: () => sun(size * 0.74),
    orbit: () => m.Circle({ radius: size * 0.31 }).setStroke(GREY, { width: 4 }),
    earth: () => earth(size * 0.62),
    moon: () => moon(size * 0.56),
  }[thing]();
  return tile(size, shown);
}

/** The tree of the picture: the root is the whole picture, and one branch holds the Earth, the Moon and its orbit. The
 * leaves are in the order of drawing, from left to right. `size` is the side of a leaf. */
export function tree(size: number): m.Mobject & {
  root: m.Mobject;
  branch: m.Mobject;
  leaves: Record<Thing, m.Mobject>;
  /** The line from the root to the Sun, from the root to the branch, and from the branch to each of its leaves. */
  lines: m.Mobject[];
} {
  const step = size * 1.35;
  const leaves = {
    sun: leaf("sun", size).moveTo([-1.5 * step, 0]),
    orbit: leaf("orbit", size).moveTo([-0.5 * step, 0]),
    earth: leaf("earth", size).moveTo([0.5 * step, 0]),
    moon: leaf("moon", size).moveTo([1.5 * step, 0]),
  };
  const knot = (at: m.Point) =>
    m
      .Circle({ radius: size * 0.17 })
      .moveTo(at)
      .setStroke({ width: 0 })
      .setFill(ENGINE, { opacity: 1 });
  const branch = knot([0.5 * step, size * 1.2]);
  const root = knot([-0.5 * step, size * 2.3]);
  const line = (from: m.Mobject, to: m.Point) => m.Line(to, from.getCenter()).setStroke(ENGINE, { width: 4 });
  const above = (object: m.Mobject): m.Point => [object.getCenter()[0], object.top()];
  const lines = [
    line(root, above(leaves.sun)),
    line(root, branch.getCenter()),
    line(branch, above(leaves.orbit)),
    line(branch, above(leaves.earth)),
    line(branch, above(leaves.moon)),
  ];
  const group = m.VGroup(...lines, root, branch, ...THINGS.map((thing) => leaves[thing]));
  return Object.assign(group.center(), { root, branch, leaves, lines });
}

/** The full Moon: the whole disc is lit. `height` is the height of the disc, so it fits an `outline` of that height. */
export const fullMoon = (height: number): m.Mobject => m.Image(moonFullSvg, { height: (height * 200) / 184 });

/** The outline of the Moon as the engine has it: a line through points. `round` is 1 for the round Moon and 0 for the
 * crescent, and a number between them is an outline between the two. All of them have the same points in the same order,
 * so each point of one has its place in the other. */
export function outline(height: number, round: number): m.Mobject & { line: m.Mobject; points: m.Mobject[] } {
  const r = height / 2;
  // The left side stays, and the right side moves.
  const side = -0.45 + 1.45 * round;
  const at = (k: number, count: number): m.Point => {
    const angle = m.PI / 2 + (k / count) * m.TAU;
    const [x, y] = [r * Math.cos(angle), r * Math.sin(angle)];
    return [x > 1e-9 ? x * side : x, y];
  };
  const many = Array.from({ length: 73 }, (_, k) => at(k, 72));
  const line = m.VMobject().setPointsAsCorners(many).setStroke(INK, { width: 5 }).setFill(INK, { opacity: 0.12 });
  const points = Array.from({ length: 12 }, (_, k) => m.Dot(at(k, 12), { radius: 0.075, color: CODE }));
  return Object.assign(m.VGroup(line, ...points), { line, points });
}

/** How far a movement is at each moment: it starts slowly and ends slowly. The time goes to the right. */
export function curve(width: number): m.Mobject & { axes: m.Mobject; line: m.Mobject } {
  const height = width * 0.62;
  const at = (t: number): m.Point => [(t - 0.5) * width, (m.smooth(t) - 0.5) * height];
  const stroke = Math.max(3, width * 1.6);
  const axes = m
    .VMobject()
    .setPointsAsCorners([
      [-width / 2, height / 2],
      [-width / 2, -height / 2],
      [width / 2, -height / 2],
    ])
    .setStroke(GREY, { width: stroke * 0.7 });
  const line = m
    .VMobject()
    .setPointsSmoothly(Array.from({ length: 21 }, (_, k) => at(k / 20)))
    .setStroke(CODE, { width: stroke });
  return Object.assign(m.VGroup(axes, line), { axes, line });
}

/** The part of the line of a curve that is behind the dot at the moment `t`, from 0 to 1. A dot that goes along the line
 * with this rate goes to the right at a steady speed: it is where the time is. */
const LENGTHS = Array.from({ length: 201 }, (_, k) => k / 200).reduce<number[]>((sum, t, k) => {
  const step = k === 0 ? 0 : Math.hypot(1 / 200, (m.smooth(t) - m.smooth(t - 1 / 200)) * 0.62);
  return [...sum, (sum.at(-1) ?? 0) + step];
}, []);
export const asTimeGoes = (t: number): number => {
  const k = Math.min(199, Math.floor(t * 200));
  const [from, to, all] = [LENGTHS[k] ?? 0, LENGTHS[k + 1] ?? 0, LENGTHS[200] ?? 1];
  return (from + (to - from) * (t * 200 - k)) / all;
};

/** A name in the picture. It is one icon, so it can be in a wrong place. */
export const label = (name: "Earth" | "Moon", height: number): m.Mobject =>
  m.Image(name === "Earth" ? labelEarthSvg : labelMoonSvg, { height });

/** The box that the engine measures around an object. A finding is red, and its line has gaps. */
export function measured(object: m.Mobject, passed = true): m.Mobject {
  const [width, height] = [object.width + 0.16, object.height + 0.1];
  const box = m.Rectangle({ width, height }).moveTo(object.getCenter());
  return passed
    ? box.setStroke(INK, { width: 3 })
    : m.DashedVMobject(box.setStroke(WRONG, { width: 5 }), { numDashes: 22 });
}

/** The frames of a video: small pictures side by side, one after the other in time. The Moon goes on in each one. */
export function film(width: number, count: number, start: number, turn: number): m.Mobject & { frames: Panel[] } {
  const each = width / (count + (count - 1) * 0.08);
  const frames = Array.from({ length: count }, (_, i) => panel(each, "finished", start + (i / (count - 1)) * turn));
  const row = m.VGroup(...frames).arrange(m.RIGHT, { buff: each * 0.08 });
  return Object.assign(row, { frames });
}

/** The movement of a description: along a path one time, along a path again and again, from one outline to another, or
 * one that only the code knows. */
export type Movement = "once" | "again" | "change" | "each";

/** Where the Moon starts on its orbit, and how far it goes: the movement that the first description keeps. */
export const START = 0.35;
export const TURN = 3.6;

/** The way that only the code knows: one round, with many small turns. It gives how far the Moon is from the Earth, as a
 * part of the radius of the orbit, at `share` of the round. */
export const wave = (share: number): number => 1 + 0.2 * Math.sin(share * m.TAU * 6);

/** The picture of another project: a pendulum on a beam, at the left end of its swing. `swing` is one swing of `moves`,
 * to the right and back. */
export function pendulum(height: number): m.Mobject & { moves: m.Mobject; swing: () => m.Animation } {
  const [top, long, side] = [height / 2, height * 0.8, 0.5];
  const beam = m.Line([-height * 0.4, top], [height * 0.4, top]).setStroke(GREY, { width: 6 });
  const at: m.Point = [-long * Math.sin(side), top - long * Math.cos(side)];
  const rod = m.Line([0, top], at).setStroke(GREY, { width: 4 });
  const bob = m
    .Circle({ radius: height * 0.13 })
    .moveTo(at)
    .setStroke({ width: 0 })
    .setFill(INK, { opacity: 1 });
  const moves = m.VGroup(rod, bob);
  return Object.assign(m.VGroup(beam, moves), {
    moves,
    swing: () =>
      m.Rotate(moves, 2 * side, {
        aboutPoint: beam.getCenter(),
        runTime: 1.6,
        rateFunc: (t: number) => (1 - Math.cos(t * m.TAU)) / 2,
      }),
  });
}

/** A movement in a scene: a violet card. It has the thing, where it goes, the curve and, below the curve, the amber bar
 * of its start and its length. For `again` the path is a ring. `each` has many small orbits, with the Moon further
 * on each one, and nothing else. */
export function description(
  width: number,
  movement: Movement,
): m.Mobject & {
  card: m.Mobject;
  thing: m.Mobject;
  path: m.Mobject;
  speed: m.Mobject & { axes: m.Mobject; line: m.Mobject };
  lasts: m.Mobject;
  looks: m.Mobject[];
} {
  const height = movement === "each" ? width * 0.62 : width * 0.31;
  const card = m
    .RoundedRectangle({ width, height, cornerRadius: width * 0.03 })
    .setStroke(ENGINE, { width: 5 })
    .setFill("#241F3A", { opacity: 1 });
  const speed = curve(width * 0.2).moveTo([width * 0.33, width * 0.025]);
  const lasts = m.VGroup(
    m
      .RoundedRectangle({ width: width * 0.2, height: width * 0.024, cornerRadius: width * 0.012 })
      .setStroke({ width: 0 })
      .setFill(CODE, { opacity: 1 })
      .moveTo([width * 0.33, -width * 0.095]),
    m.Line([width * 0.23, -width * 0.12], [width * 0.23, -width * 0.07]).setStroke(INK, { width: Math.max(3, width) }),
  );
  if (movement === "each") {
    const [cols, rows, step, r] = [8, 5, width * 0.115, width * 0.034];
    const all = m.VGroup(
      ...Array.from({ length: cols * rows }, (_, k) => {
        const [x, y] = [((k % cols) - (cols - 1) / 2) * step, ((rows - 1) / 2 - Math.floor(k / cols)) * step];
        const share = k / (cols * rows - 1);
        const [far, angle] = [r * wave(share), START + TURN + share * m.TAU];
        return m.VGroup(
          m.Circle({ radius: r }).moveTo([x, y]).setStroke(GREY, { width: 2 }),
          moon(width * 0.036).moveTo([x + far * Math.cos(angle), y + far * Math.sin(angle)]),
        );
      }),
    );
    return Object.assign(m.VGroup(card, all), { card, thing: all, path: all, speed, lasts, looks: all.submobjects });
  }
  const stroke = Math.max(3, width * 1.2);
  if (movement === "change") {
    const thing = outline(width * 0.17, 1)
      .line.setStroke({ width: stroke })
      .moveTo([-width * 0.34, 0]);
    const end = outline(width * 0.17, 0)
      .line.setStroke({ width: stroke })
      .moveTo([width * 0.05, 0]);
    const arrow = m
      .Arrow([-width * 0.21, 0], [-width * 0.03, 0], { buff: 0, tipLength: width * 0.045, strokeWidth: stroke })
      .setColor(INK);
    const path = m.VGroup(arrow, end);
    return Object.assign(m.VGroup(card, thing, path, speed, lasts), { card, thing, path, speed, lasts, looks: [] });
  }
  const thing = moon(width * 0.17).moveTo([-width * 0.34, 0]);
  const radius = width * 0.095;
  const ring = m.Arc({ radius, startAngle: START, angle: movement === "again" ? m.TAU - 0.4 : TURN });
  const tip = m
    .Triangle()
    .setStroke({ width: 0 })
    .setFill(INK, { opacity: 1 })
    .scale(width * 0.032);
  const end = ring.pointFromProportion(1);
  const before = ring.pointFromProportion(0.97);
  tip.rotate(Math.atan2(end[1] - before[1], end[0] - before[0]) - m.PI / 2).moveTo(end);
  const path = m.VGroup(ring.setStroke(INK, { width: stroke }), tip).moveTo([0, 0]);
  return Object.assign(m.VGroup(card, thing, path, speed, lasts), { card, thing, path, speed, lasts, looks: [] });
}

/** The closed box around the engine: a thick wall with one door, at its right side. */
export function closedBox(width: number, height: number): m.Mobject & { wall: m.Mobject; door: m.Point } {
  const [x, y, gap] = [width / 2, height / 2, height * 0.2];
  const wall = m
    .VMobject({ jointType: m.LineJointType.ROUND, capStyle: m.CapStyleType.ROUND })
    .setPointsAsCorners([
      [x, gap],
      [x, y],
      [-x, y],
      [-x, -y],
      [x, -y],
      [x, -gap],
    ])
    .setStroke(GREY, { width: 20 });
  return Object.assign(m.VGroup(wall), { wall, door: [x, 0] as m.Point });
}

/** The list of what can go through the door: a small sheet with a tile of code and a scene on it. */
export function passList(height: number, ...items: m.Mobject[]): m.Mobject {
  const sheet = m
    .RoundedRectangle({ width: height * 0.72, height, cornerRadius: height * 0.06 })
    .setStroke(INK, { width: 4 })
    .setFill(INSIDE, { opacity: 1 });
  const rows = m.VGroup(...items).arrange(m.DOWN, { buff: height * 0.1 });
  return m.VGroup(sheet, rows);
}

/** Who draws a scene. */
export const brush = (height: number): m.Mobject => m.Image(brushSvg, { height });

/** The colour of the example picture at a point of a frame that is 16 wide and 9 high. */
function colorAt(x: number, y: number, angle: number): string {
  const [ex, r] = [2.56, 3.2];
  const [mx, my] = [ex + r * Math.cos(angle), r * Math.sin(angle)];
  if (Math.hypot(x - mx, y - my) < 1.05) return x < mx ? "#F3E3A6" : "#465362";
  if (Math.hypot(x - ex, y) < 1.4) return (Math.floor(x * 1.3) + Math.floor(y * 1.3)) % 3 === 0 ? "#6FBF8B" : "#3F86D0";
  if (Math.hypot(x + 5.12, y) < 1.35) return "#F9C440";
  return Math.abs(Math.hypot(x - ex, y) - r) < 0.26 ? GREY : INSIDE;
}

/** What a painter gets for one frame: the outlines of its things, each at its place, with no colour in them. */
export function shapes(width: number, angle: number): m.Mobject {
  const shown = panel(width, "finished", angle);
  const ring = (thing: m.Mobject, part = 1) =>
    m
      .Circle({ radius: (thing.height / 2) * part })
      .moveTo(thing.getCenter())
      .setStroke(INK, { width: 4 });
  return m.VGroup(ring(shown.sun, 0.75), ring(shown.orbit), ring(shown.earth), ring(shown.moon));
}

const COLS = 48;
const ROWS = 27;

/** One row of squares: `colorOf` gives the colour at a column. Squares of one colour that touch are one shape, so the
 * scene stays small. */
function squares(width: number, j: number, colorOf: (x: number) => string | null): m.Mobject {
  const side = width / COLS;
  const row = m.VGroup();
  for (let i = 0; i < COLS;) {
    const color = colorOf(i);
    let end = i + 1;
    while (end < COLS && colorOf(end) === color) end++;
    if (color != null)
      row.add(
        m
          .Rectangle({ width: (end - i) * side, height: side * 1.15 })
          .setStroke({ width: 0 })
          .setFill(color, { opacity: 1 })
          .moveTo([((i + end) / 2 - COLS / 2) * side, ((ROWS - 1) / 2 - j) * side]),
      );
    i = end;
  }
  return row;
}

const cell = (i: number, j: number, angle: number): string =>
  colorAt(((i + 0.5) / COLS - 0.5) * 16, ((ROWS - 1) / 2 - j) / 3, angle);

/** A frame as pixels, with a grey frame around them. `rows` are its rows of pixels from the top, so a painter can make
 * them one after the other. */
export function pixels(width: number, angle = 0.9): m.Mobject & { border: m.Mobject; rows: m.Mobject[] } {
  const border = m
    .Rectangle({ width: width + 0.06, height: (width / COLS) * ROWS + 0.06 })
    .setStroke(GREY, { width: 4 })
    .setZIndex(1);
  const rows = Array.from({ length: ROWS }, (_, j) => squares(width, j, (i) => cell(i, j, angle)));
  return Object.assign(m.VGroup(...rows, border), { border, rows });
}

/** The pixels at the edges of the shapes, in white: the only ones that can differ between two painters. */
export const edges = (width: number, angle = 0.9): m.Mobject =>
  m.VGroup(
    ...Array.from({ length: ROWS }, (_, j) =>
      squares(width, j, (i) => {
        const here = cell(i, j, angle);
        const [right, below] = [cell(i + 1, j, angle), cell(i, j + 1, angle)];
        const edge = (other: string) => other !== here && (other === INSIDE || here === INSIDE);
        return edge(right) || edge(below) ? INK : null;
      }),
    ),
  );

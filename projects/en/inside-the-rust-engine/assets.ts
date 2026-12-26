// The objects that only Inside the Rust Engine has. The others come from `example-kit/request-video` and
// `example-kit/chapter-video`. The `storyboard` of index.ts gives the meaning of each one, and asset-examples.ts draws
// all of them in one picture. Nothing here is added to a scene: a move does it.
import { m } from "@beff/aula";
import { CODE, ENGINE } from "example-kit/chapter-video";
import { earth, GREY, INK, INSIDE, moon, panel, type Panel, sun } from "example-kit/request-video";

import brushSvg from "./pictures/brush.svg";
import labelEarthSvg from "./pictures/label-earth.svg";
import labelMoonSvg from "./pictures/label-moon.svg";

/** Red: a finding or an error, always with a cross. */
export const WRONG = "#E4635D";
/** The dark side of the engine, as in its window. */
const DARK = "#11141B";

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
  const line = (from: m.Mobject, to: m.Point) => m.Line(from.getCenter(), to).setStroke(ENGINE, { width: 4 });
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

/** The outline of the Moon as the engine has it: a line through points. `full` is the round Moon, and not `full` is the
 * crescent. The two have the same points in the same order, so each point of one has its place in the other. */
export function outline(height: number, full: boolean): m.Mobject & { line: m.Mobject; points: m.Mobject[] } {
  const r = height / 2;
  // Down the left side, which stays, and up the right side, which moves.
  const at = (k: number, count: number): m.Point => {
    const angle = m.PI / 2 + (k / count) * m.TAU;
    const right = Math.cos(angle) > 1e-9;
    const [x, y] = [r * Math.cos(angle), r * Math.sin(angle)];
    return [right && !full ? -x * 0.45 : x, y];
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
export function film(width: number, count: number, turn = 1.6): m.Mobject & { frames: Panel[] } {
  const each = width / (count + (count - 1) * 0.08);
  const frames = Array.from({ length: count }, (_, i) => panel(each, "finished", 0.6 + (i / (count - 1)) * turn));
  const row = m.VGroup(...frames).arrange(m.RIGHT, { buff: each * 0.08 });
  return Object.assign(row, { frames });
}

/** What a description says about a movement: it goes one time, it repeats, or nobody can describe it, and it is a look
 * for each frame. */
export type Movement = "once" | "again" | "each";

/** A movement in a scene: a violet card. The first two forms have the thing, its path and its curve; `again` closes the
 * path to a ring with an arrow. `each` has no path and no curve: it has the thing again and again. */
export function description(
  width: number,
  movement: Movement,
): m.Mobject & { card: m.Mobject; thing: m.Mobject; path: m.Mobject; speed: m.Mobject } {
  const height = movement === "each" ? width * 0.62 : width * 0.31;
  const card = m
    .RoundedRectangle({ width, height, cornerRadius: width * 0.03 })
    .setStroke(ENGINE, { width: 5 })
    .setFill("#241F3A", { opacity: 1 });
  if (movement === "each") {
    const all = m
      .VGroup(...Array.from({ length: 60 }, () => moon(width * 0.062)))
      .arrangeInGrid({ rows: 6, cols: 10, buff: width * 0.026 });
    return Object.assign(m.VGroup(card, all), { card, thing: all, path: all, speed: all });
  }
  const thing = moon(width * 0.17).moveTo([-width * 0.34, 0]);
  const radius = width * 0.095;
  const ring = m.Arc({ radius, startAngle: 0.35, angle: movement === "again" ? m.TAU - 0.75 : 3.6 });
  const tip = m
    .Triangle()
    .setStroke({ width: 0 })
    .setFill(INK, { opacity: 1 })
    .scale(width * 0.032);
  const end = ring.pointFromProportion(1);
  const before = ring.pointFromProportion(0.97);
  tip.rotate(Math.atan2(end[1] - before[1], end[0] - before[0]) - m.PI / 2).moveTo(end);
  const path = m.VGroup(ring.setStroke(INK, { width: Math.max(3, width * 1.2) }), tip).moveTo([0, 0]);
  const speed = curve(width * 0.22).moveTo([width * 0.33, 0]);
  return Object.assign(m.VGroup(card, thing, path, speed), { card, thing, path, speed });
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

/** A frame as pixels. `rows` are its rows of pixels from the top, so a painter can make them one after the other. */
export function pixels(width: number, angle = 0.9): m.Mobject & { back: m.Mobject; rows: m.Mobject[] } {
  const [cols, count] = [48, 27];
  const side = width / cols;
  const back = m
    .Rectangle({ width: width + 0.08, height: side * count + 0.08 })
    .setStroke(GREY, { width: 4 })
    .setFill(DARK, { opacity: 1 });
  const rows = Array.from({ length: count }, (_, j) => {
    const y = (count - 1) / 2 - j;
    const row = m.VGroup();
    // Pixels of one colour that touch are one shape, so the scene stays small.
    for (let i = 0; i < cols;) {
      const color = colorAt(((i + 0.5) / cols - 0.5) * 16, y / 3, angle);
      let end = i + 1;
      while (end < cols && colorAt(((end + 0.5) / cols - 0.5) * 16, y / 3, angle) === color) end++;
      row.add(
        m
          .Rectangle({ width: (end - i) * side, height: side * 1.15 })
          .setStroke({ width: 0 })
          .setFill(color, { opacity: 1 })
          .moveTo([((i + end) / 2 - cols / 2) * side, y * side]),
      );
      i = end;
    }
    return row;
  });
  return Object.assign(m.VGroup(back, ...rows), { back, rows });
}

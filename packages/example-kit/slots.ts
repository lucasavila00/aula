/** Insurance slots: `Slot`, an open-top container with a fixed cap line, filled with
 * segments of kind "existing", "new" or "cash". */
import { m } from "@beff/lonim";

import { follower } from "./follow.ts";
import { ASSET, DIM, EQUITY, LOSS } from "./palette.ts";

const FILLS = ["existing", "new", "cash"];

export interface SlotOptions {
  /** The inner width. */
  width: number;
  /** The stroke width of the walls. */
  wall: number;
  color: m.Color;
  /** The wall height. `null`: 1.9 times the cap height. */
  depth: number | null;
  /** A lower, thinner cap line for "cash" segments. `null`: none. */
  subCap: number | null;
}

const SLOT: SlotOptions = {
  width: 0.9,
  wall: 2.5,
  color: DIM,
  depth: null,
  subCap: null,
};

/**
 * An insurance slot at `x` on `floor` with a cap of `cap` amounts drawn `unit` high
 * each. Children: walls, cap line (and the sub-cap line). Methods: mob(), capLine(),
 * capY(), x0(), floor(), contents(segments).
 * `contents([[amount, kind], ...])` stacks contents from the floor up, as a new group of
 * filled rectangles for the chapter to add or morph into. Kinds: "existing" (already
 * held, grey; it still takes room under the cap), "new" (insured teal below the cap,
 * uncovered red above it), "cash" (insured only up to the sub-cap of cash in total,
 * and below the main cap; without a sub-cap it is like "new").
 */
export function Slot(x: number, floor: number, cap: number, unit: number, given: Partial<SlotOptions> = {}) {
  const o = { ...SLOT, ...given };
  const depth = o.depth === null ? cap * unit * 1.9 : o.depth;
  const left = x - o.width / 2.0;
  const right = x + o.width / 2.0;
  const walls = m
    .Polyline([left, floor + depth], [left, floor], [right, floor], [right, floor + depth])
    .setStroke(o.color, { width: o.wall, opacity: 1.0 });
  const y = floor + cap * unit;
  const capLine = m.Line([left - 0.12, y], [right + 0.12, y]).setStroke(EQUITY, { width: 3.0, opacity: 1.0 });
  const group = m.VGroup(walls, capLine);
  if (o.subCap !== null) {
    const sy = floor + o.subCap * unit;
    group.add(m.Line([left, sy], [right, sy]).setStroke(EQUITY, { width: 1.5, opacity: 1.0 }));
  }
  const s = { x0: x, floor, cap, unit, w: o.width, subCap: o.subCap };
  // A recap scales and moves the drawing: the numbers follow the walls.
  const sync = follower(walls, (scale, old, nw) => {
    s.x0 = (s.x0 - old[0]) * scale + nw[0];
    s.floor = (s.floor - old[1]) * scale + nw[1];
    s.unit *= scale;
    s.w *= scale;
  });
  return m.component("Slot", group, {
    /** The group. */
    mob() {
      return group;
    },
    /** The cap line. */
    capLine() {
      return group.submobjects[1]!;
    },
    /** The y of the cap line. */
    capY() {
      sync();
      return s.floor + s.cap * s.unit;
    },
    /** The centre x. */
    x0() {
      sync();
      return s.x0;
    },
    /** The floor y. */
    floor() {
      sync();
      return s.floor;
    },
    /** The stacked contents for `segments` (`[amount, kind]` pairs from the floor up;
     * kind "existing", "new" or "cash"), as a new group of filled rectangles. */
    contents(segments: readonly (readonly [number, string])[]) {
      sync();
      const parts = m.VGroup();
      let level = 0.0;
      let cash = 0.0;
      for (const [value, kind] of segments) {
        if (!FILLS.includes(kind)) {
          m.fail("E-KIT-UNKNOWN-FILL", `Slot.contents: unknown fill "${kind}"; use one of ${FILLS.join(", ")}`, {
            got: kind,
            allowed: FILLS,
          });
        }
        const pieces: [number, number, m.Color][] = [];
        if (kind === "existing") {
          pieces.push([level, level + value, DIM]);
        } else if (kind === "cash" && s.subCap !== null) {
          const covered = Math.max(Math.min(Math.min(value, s.subCap - cash), s.cap - level), 0.0);
          if (covered > 0.0) {
            pieces.push([level, level + covered, ASSET]);
          }
          if (covered < value) {
            pieces.push([level + covered, level + value, LOSS]);
          }
          cash += value;
        } else {
          const low = level;
          const high = level + value;
          if (low < s.cap) {
            pieces.push([low, Math.min(high, s.cap), ASSET]);
          }
          if (high > s.cap) {
            pieces.push([Math.max(low, s.cap), high, LOSS]);
          }
        }
        for (const [a, b, color] of pieces) {
          const h = (b - a) * s.unit;
          parts.add(
            m
              .Rectangle({ width: s.w - 0.12, height: Math.max(h, 0.001) })
              .setStroke(color, { width: 0.0, opacity: 1.0 })
              .setFill(color, { opacity: 0.75 })
              .moveTo([s.x0, s.floor + a * s.unit + h / 2.0]),
          );
        }
        level += value;
      }
      return parts;
    },
  });
}

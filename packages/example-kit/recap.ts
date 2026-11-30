/** The recap layout: core objects side by side at readable size. */
import { type Animation, type Mobject, type Plain, type Point, Transform, fail, options } from "@beff/lonim";

import { type FiniteNumber, Parsers } from "./parsers.ts";
const size = (m: Mobject): Point => {
  const b = m.bounds();
  return b === undefined ? [0.0, 0.0] : [b[1][0] - b[0][0], b[1][1] - b[0][1]];
};

export interface RecapOptions {
  /** The top of the panels. */
  top: FiniteNumber;
  /** The bottom of the panels. */
  bottom: FiniteNumber;
  /** The width of all panels with their gaps. */
  total: FiniteNumber;
  gap: FiniteNumber;
  /** Objects per column: `[2, 1]` is two stacked left and one right, and the widest object
   * of a column sets its width. `null`: one object per column. */
  columns: number[] | null;
}

const RECAP: Plain<RecapOptions> = {
  top: 2.7,
  bottom: -3.3,
  total: 13.6,
  gap: 0.5,
  columns: null,
};

// The objects moved into their panels (copies), with their components refit.
function targets(where: string, items: readonly Mobject[], given: Partial<Plain<RecapOptions>>): Mobject[] {
  const o = options("Recap", given, RECAP, Parsers.RecapOptions);
  const n = items.length;
  const columns = o.columns === null ? items.map(() => 1) : o.columns;
  const held = columns.reduce((a, c) => a + c, 0);
  if (held !== n) {
    fail(
      "E-KIT-RECAP-COLUMNS",
      `${where}: columns [${columns.join(", ")}] hold ${held} objects, but ${n} were given; the column counts must add up to the number of objects`,
    );
  }
  if (n > 3 || !columns.every((c) => c <= 2)) {
    fail(
      "E-KIT-RECAP-TOO-MANY",
      `${where}: ${n} objects in columns [${columns.join(", ")}] are too small to read; use at most three objects and at most two per column`,
    );
  }
  const groups: Mobject[][] = [];
  let start = 0;
  for (const count of columns) {
    groups.push(items.slice(start, start + count));
    start += count;
  }
  const shares = columns.every((c) => c === 1)
    ? groups.map(() => 1.0)
    : groups.map((g) => g.reduce((acc, m) => Math.max(acc, size(m)[0]), 0.0));
  // Rust `iter().sum()` of f64 starts at -0.0.
  const totalShare = shares.reduce((acc, v) => acc + v, -0);
  const room = o.total - o.gap * (groups.length - 1.0);
  const cells: [number, number, number, number][] = [];
  let left = -o.total / 2.0;
  groups.forEach((group, gi) => {
    const width = (room * shares[gi]!) / totalShare;
    const count = group.length;
    const height = (o.top - o.bottom - o.gap * (count - 1.0)) / count;
    for (let i = 0; i < group.length; i++) {
      const y = o.top - height / 2.0 - i * (height + o.gap);
      cells.push([width, height, left + width / 2.0, y]);
    }
    left += width + o.gap;
  });
  return items.map((m, i) => {
    const [width, height, x, y] = cells[i]!;
    const target = m.copy();
    const [w, h] = size(target);
    const scale = Math.min(width / Math.max(w, 1e-6), height / Math.max(h, 1e-6));
    const before = target.getCenter();
    target.scale(scale);
    target.moveTo([x, y]);
    const after = target.getCenter();
    for (const part of m.getFamily()) {
      part.refit(scale, before, after);
    }
    return target;
  });
}

/**
 * Animations (an array) that bring the video's core objects back side by side for the
 * recap. Each object gets a panel and scales to fill it, so no picture is a miniature.
 * Components that rebuild their own geometry (a sheet's `to`, a tank's level, a
 * curve's `to`) are refit to the new scale and place. Play them on the first phrase of
 * the recap. `items` are Mobjects or components. At most three objects and two per column
 * (E-KIT-RECAP-TOO-MANY).
 */
export function recap(items: readonly Mobject[], given: Partial<Plain<RecapOptions>> = {}): Animation[] {
  return targets("recap", items, given).map((t, i) => Transform(items[i]!, t));
}

/** `recap` applied at once, for objects that appear already in their recap panels.
 * Same options as `recap`. */
export function placeRecap(items: readonly Mobject[], given: Partial<Plain<RecapOptions>> = {}): void {
  targets("placeRecap", items, given).forEach((t, i) => {
    items[i]!.becomePointsOf(t);
  });
}

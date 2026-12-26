// The geometry of the layout rules, on the boxes of the facts of the stage. Each test computes
// the centre and the size of a box from its corners; a box on an edge gives the same answer.

import type { Rect } from "@beff/aula";

/** A box as its centre and its size. */
export interface Bx {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function bx(b: Rect): Bx {
  return {
    x: (b.low[0] + b.high[0]) / 2,
    y: (b.low[1] + b.high[1]) / 2,
    width: b.high[0] - b.low[0],
    height: b.high[1] - b.low[1],
  };
}

/** The bottom edge of `b`. */
export const bottom = (b: Bx): number => b.y - b.height / 2;

/** The top edge of `b`. */
export const top = (b: Bx): number => b.y + b.height / 2;

/** `b` moved by `dx` and `dy`. */
export const moved = (b: Bx, dx: number, dy: number): Bx => ({ ...b, x: b.x + dx, y: b.y + dy });

/** `b` lies in the box of half-sizes `half` around the centre of the frame (edges inclusive). */
export function within(b: Bx, half: readonly [number, number]): boolean {
  return Math.abs(b.x) + b.width / 2 <= half[0] && Math.abs(b.y) + b.height / 2 <= half[1];
}

/** `b` grown by `margin` on each side. */
export function grown(b: Bx, margin: readonly [number, number]): Bx {
  return { ...b, width: b.width + 2 * margin[0], height: b.height + 2 * margin[1] };
}

/** `p` and `q` share an area (touching edges do not). */
export function overlap(p: Bx, q: Bx): boolean {
  const dx = (p.width + q.width) / 2 - Math.abs(p.x - q.x);
  const dy = (p.height + q.height) / 2 - Math.abs(p.y - q.y);
  return dx > 0 && dy > 0;
}

/** `inner` lies fully inside `outer` (edges inclusive). */
export function covers(outer: Bx, inner: Bx): boolean {
  return (
    inner.x - inner.width / 2 >= outer.x - outer.width / 2 &&
    inner.x + inner.width / 2 <= outer.x + outer.width / 2 &&
    inner.y - inner.height / 2 >= outer.y - outer.height / 2 &&
    inner.y + inner.height / 2 <= outer.y + outer.height / 2
  );
}

/** `point` is inside `b` grown by `margin` (edges exclusive). */
export function inside(point: readonly [number, number], b: Bx, margin: number): boolean {
  return Math.abs(point[0] - b.x) < b.width / 2 + margin && Math.abs(point[1] - b.y) < b.height / 2 + margin;
}

/** A string as Rust's `{:?}` writes it in the messages: in double quotes, escaped. */
export const quote: (s: string) => string = JSON.stringify;

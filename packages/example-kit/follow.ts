// Keeps the numbers of a component in step with its drawing after a scale or a move.
import { m } from "@beff/lonim";

/** A function that compares `anchor` (a part that only a scale or a move changes, such as a
 * floor line) with the last call. When the anchor was scaled and moved (a recap, a shift),
 * it calls `update(scale, oldCenter, newCenter)` one time. A component calls it before it
 * reads its own geometry. */
export function follower(
  anchor: m.Mobject,
  update: (scale: number, oldCenter: m.Point, newCenter: m.Point) => void,
): () => void {
  let center = anchor.getCenter();
  let width = anchor.width;
  return () => {
    const now = anchor.getCenter();
    const w = anchor.width;
    if (now[0] === center[0] && now[1] === center[1] && w === width) return;
    update(w / width, center, now);
    center = now;
    width = w;
  };
}

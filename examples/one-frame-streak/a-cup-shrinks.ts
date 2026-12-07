import { m, defineChapter, say, show, paragraph } from "@beff/aula";

/** An open cup, `w` wide and `h` high, with its bottom centre at the origin. */
const cup = (w: number, h = 1.1): m.Mobject =>
  m.Polyline([-w / 2, h], [-w / 2, 0], [w / 2, 0], [w / 2, h]).setStroke("#EBB24C", { width: 4 });

// #338: GrowFromCenter is a pure scale, which the engine writes as a layer transform. The
// ReplacementTransform into a cup of another shape is not, so the layer goes back to path
// keyframes. With no hold keyframe at that switch, lottie-web draws a larger, shifted cup between
// the two frames.
export default defineChapter({
  heading: "A cup shrinks",
  metaphor: "a cup",
  // Off: the spike detector finds a frame that differs from both neighbours while they agree. A
  // moving camera makes each frame differ, so it would hide the spike of #338.
  camera: "off",
  rows: () => [
    paragraph(),
    say`A cup is drawn on the screen, and it waits, and then it shrinks into a small cup at the upper right of the screen.`,
    show`the cup grows, waits, then shrinks into a wider small cup``25%`((s) => {
      const big = cup(1.3).moveTo([-1, 0]);
      s.play(m.GrowFromCenter(big));
      s.wait();
      s.play(m.ReplacementTransform(big, cup(2.0).scale(0.25).moveTo([2, 1])));
      s.wait();
    }),
  ],
});

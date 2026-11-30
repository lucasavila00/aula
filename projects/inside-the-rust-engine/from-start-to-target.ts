import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const ANIM = "crates/aula-core/src/anim.rs";
const RATE = "crates/aula-core/src/rate.rs";

export default defineChapter({
  heading: "From start to target",
  metaphor:
    "a morph: a faint start copy and a solid target copy of the teal box, with an amber progress bar under them that fills from zero to one.",
  rows: () => {
    return [
      paragraph`an animation is three calls: begin, then interpolate on each frame, then finish.`({ sources: [ANIM] }),
      say`An animation in the engine answers three calls.`,
      show`a code panel with the three calls of the Animation trait appears at the left: begin, interpolate and finish`,
      say`Begin prepares it. Interpolate runs once for each frame, with the progress from zero to one. Finish sets the end state.`,
      show`at the right, an amber progress bar fills from zero to one in steps, one step for each frame, and a final tick marks finish`,

      paragraph`most animations are a morph: each node moves from a start state to a target state.`({ sources: [ANIM] }),
      say`Most animations are one kind, a morph.`,
      show`the code panel leaves; a faint copy of the teal box appears at the left as the start, and a solid copy at the right as the target`,
      say`On begin, the morph builds a start state and a target state for every node of the tree, and gives both the same number of points.`,
      show`each copy gets the same row of small point dots along its outline, and grey lines pair each start dot with its target dot`,
      say`A fade in starts from a transparent copy and ends on the node as it is.`,
      show`the pairing lines leave; the progress bar fills, and the box in the middle goes from transparent to solid as the bar fills`,

      paragraph`a rate function bends the linear progress, so the motion starts and ends slowly.`({ sources: [RATE, ANIM] }),
      say`The progress is linear. A rate function bends it.`,
      show`a small graph appears: a straight grey diagonal, and the amber S curve of smooth over it`,
      say`The default, smooth, starts slow and ends slow, so the box eases in and out.`,
      show`a dot runs along the S curve while the box moves from left to right, slow at both ends`,
    ];
  },
});

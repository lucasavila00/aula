import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default defineChapter({
  heading: "From a tree to pixels",
  metaphor: "the three core objects side by side: the scene tree, the frame grid and the pixel grid.",
  rows: () => {
    return [
      paragraph`recap: a tree of nodes morphs on a clock of whole frames, and the frames become pixels.`({
        sources: ["recap"],
      }),
      say`So a picture is a tree of shared nodes, and each animation morphs its nodes from a start to a target.`,
      show`at the left, the scene tree comes back, and its teal box fades in from transparent to solid`,
      say`The clock counts whole frames, and every word snaps to one.`,
      show`at the center, the frame grid comes back, and a white word tick slides down onto its frame tick`,
      say`The engine records the frames as Lottie layers and checks them, and the renderer draws them as the same pixels every time.`,
      show`at the right, a lane with keyframe dots comes back, and a pixel grid builds beside it`,
    ];
  },
});

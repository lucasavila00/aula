import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

import { PIC, VALUE, edge, frameGrid, picture, pixelGrid, treeNode, wordTick } from "./parts.ts";

const { AUDIO, GREY, INK } = kit.aula;

/** The pixels of the teal box in the pixel grid. */
const inside = (c: number, r: number): boolean => c >= 3 && c <= 10 && r >= 2 && r <= 6;
/** The white pixels of the label inside the teal box. */
const labelPixel = (c: number, r: number): boolean => r === 4 && c >= 5 && c <= 8;

export default AulaChapter({
  id: "from-a-tree-to-pixels",
  heading: say`From a tree to pixels`,
  metaphor: "the three core objects side by side: the scene tree, the frame grid and the pixel grid.",
  camera: "breathe",
  timeline: () => {
    // Left: the scene tree and the teal box that it draws.
    const group = treeNode("group", [-4.6, 1.3]);
    const boxNode = treeNode("box", [-5.4, 0.2], 1.1);
    const textNode = treeNode("text", [-3.8, 0.2], 1.1);
    const tree = m.VGroup(edge(group, boxNode), edge(group, textNode), group, boxNode, textNode);
    const pic = picture([-4.6, -1.7], 1.0);

    // Center: the frame grid, the narration strip and one word tick between two frame ticks.
    const grid = frameGrid(-2.0, 0.5, 9, -1.1);
    const strip = m
      .Rectangle({ width: 4.0, height: 0.45 })
      .setStroke(AUDIO, { width: 2 })
      .setFill(AUDIO, { opacity: 0.35 })
      .moveTo([0, 0.0]);
    const word = wordTick(grid.x(4) + 0.21, -0.2, 0.36);

    // Right: one lane with keyframe dots, and the pixel grid.
    const lane = m.Line([2.6, 1.2], [6.6, 1.2]).setStroke(GREY, { width: 6 });
    const dots = [0, 3, 4, 5].map((i) =>
      m
        .Dot([2.85 + i * 0.5, 1.2], { radius: 0.09 })
        .setFill(VALUE, { opacity: 1 })
        .setStroke(VALUE, { width: 0 }),
    );
    const pixels = pixelGrid([4.6, -1.0], 14, 9, 0.28, (c, r) =>
      labelPixel(c, r) ? INK : inside(c, r) ? PIC : "#1B222B",
    );

    return [
      paragraph`recap: a tree of nodes morphs on a clock of whole frames, and the frames become pixels.`({
        sources: [],
      }),
      say`A picture is a tree of shared nodes, and each animation morphs them from start to target.`,
      show`at the left, the scene tree comes back, and its teal box fades in from transparent to solid``25%`((s) => {
        s.play(m.FadeIn(tree));
        s.play(m.FadeIn(pic.group, { shift: m.mul(m.UP, 0.3) }));
      }),
      say`The clock counts whole frames. The words snap onto its ticks.`,
      show`at the center, the frame grid comes back, and a white word tick slides down onto its frame tick``50%`(
        (s) => {
          s.play(m.FadeIn(grid.group), m.FadeIn(strip), m.FadeIn(word));
          s.play(word.animate.moveTo([grid.x(4), -0.92]));
        },
      ),
      say`The engine records and checks the frames as one scene. The renderer always draws the same pixels.`,
      show`at the right, a lane with keyframe dots comes back, and a pixel grid builds beside it``25%`((s) => {
        s.play(m.Create(lane));
        s.play(m.LaggedStart(...dots.map((d) => m.FadeIn(d)), { lagRatio: 0.4 }));
        s.play(m.LaggedStart(...pixels.rows.map((r) => m.FadeIn(r)), { lagRatio: 0.3 }));
      }),
    ];
  },
});

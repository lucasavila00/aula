import { m, defineChapter, say, show } from "@beff/aula";

import { paragraph } from "../../src/index.ts";

/** One paragraph with an empty mechanism: `aula check` warns. */
export default defineChapter({
  id: "a-square",
  heading: "A square",
  metaphor: "a yellow square",
  camera: "off",
  rows: () => [
    paragraph``({ sources: [] }),
    say`A square fades in.`,
    show`a yellow square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 2 }).setFill(m.YELLOW, { opacity: 0.5 })));
    }),
  ],
});

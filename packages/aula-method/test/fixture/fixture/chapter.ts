import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

/** One paragraph with an empty mechanism: `aula check` warns. */
export default AulaChapter({
  id: "a-square",
  heading: say`A square`,
  metaphor: "a yellow square",
  ambientMotion: "off",
  timeline: () => [
    paragraph``({ sources: [] }),
    say`A square fades in.`,
    show`a yellow square fades in``25%`((s) => {
      const bonds = m.Text("bonds", { fontSize: 28 });
      s.play(
        m.FadeIn(m.Square({ sideLength: 2 }).setFill(m.YELLOW, { opacity: 0.5 })),
        m.FadeIn(m.Arrow([-3, -2], [3, -2])),
        m.FadeIn(bonds.moveTo([0, -2 + bonds.height / 2 + 0.035])),
      );
    }),
  ],
});

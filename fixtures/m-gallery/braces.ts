import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "braces",
  heading: say`Braces`,
  metaphor: "a box measured on its sides.",
  ambientMotion: "off",
  timeline: () => {
    const box = m.Rectangle({ width: 3, height: 1.6 }).moveTo([-3, -0.4]);
    const under = m.Brace(box, m.DOWN);
    const side = m.Brace(box, m.RIGHT, { sharpness: 1 });
    const slanted = m.Brace(box, [1, 1]);
    const between = m.BraceBetweenPoints([1, -2], [5, 0]);
    const labelled = m.BraceLabel(m.Line([1, 1], [5, 1]), "x^2", { braceDirection: m.UP });
    const all = m.VGroup(box, under, side, slanted, between, labelled);
    return [
      paragraph(),
      say`Braces go under a box, beside it, on a slant, between two points and over a line with a label.`,
      show`a box with three braces, a brace between two points and a labelled brace fade in``25%`((s) => {
        s.play(m.FadeIn(all));
      }),
    ];
  },
});

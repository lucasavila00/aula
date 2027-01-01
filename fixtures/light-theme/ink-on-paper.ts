import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "ink-on-paper",
  heading: say`Ink on paper`,
  metaphor: "dark ink on a light page.",
  ambientMotion: "off",
  timeline: () => {
    const word = m.Text("Ink", { fontSize: 72 }).shift([0, 1.5]);
    const formula = m.MathTex("a^2 + b^2 = c^2");
    const square = m.Square({ sideLength: 1.2 }).shift([-3, -1.8]);
    const arrow = m.Arrow([-2, -1.8], [2, -1.8]);
    const accent = m.Square({ sideLength: 1.2, color: "#B4432C" }).shift([3, -1.8]);
    return [
      paragraph(),
      say`A light theme gives a light background and a dark ink.`,
      show`the word Ink writes, and the formula under it``25%`((s) => {
        s.play(m.Write(word), m.Write(formula));
      }),
      say`A text or a shape with no colour takes the ink, and a colour on the call still wins.`,
      show`a square, an arrow and an accent square appear``25%`((s) => {
        s.play(m.Create(square), m.GrowArrow(arrow), m.Create(accent));
      }),
    ];
  },
});

import { m, defineChapter, say, show, paragraph } from "@beff/aula";

export default defineChapter({
  id: "a-formula",
  heading: "A formula",
  metaphor: "one line of algebra",
  camera: "off",
  rows: () => [
    paragraph(),
    say`Equity is the gap.`,
    show`the formula writes itself``25%`((s) => {
      s.play(m.Write(m.MathTex("E", "=", "A", "-", "L", { fontSize: 72 })));
    }),
  ],
});

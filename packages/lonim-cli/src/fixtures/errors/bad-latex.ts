import { m, defineChapter } from "@beff/lonim";

export default defineChapter({
  heading: "Bad LaTeX",
  metaphor: "a formula",
  body: (c) => {
    c.paragraph();
    c.say("Words.");
    c.add(m.MathTex("a^2", "+", "\\frac{b}"));
  },
});

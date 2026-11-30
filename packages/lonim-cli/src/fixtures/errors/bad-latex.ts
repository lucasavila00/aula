import { m, defineScene } from "@beff/lonim";

export default defineScene({ heading: "Bad LaTeX", metaphor: "a formula" }, (s) => {
  s.paragraph({ sources: ["recap"], mechanism: "m", labels: [] });
  s.say("Words.");
  s.add(m.MathTex("a^2", "+", "\\frac{b}"));
});

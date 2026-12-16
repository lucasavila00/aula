import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aFormula from "./a-formula.ts";

export default AulaVideo({
  id: "short-formula",
  music: false,
  title: say`Short Formula`,
  theme,
  storyboard: `A test fixture: the second video of the section "Short" (fixtures/short/index.ts). It has one m.MathTex, so the page loads MathJax. The web tests play it to its end.`,
  thumbnail: () => m.MathTex("a + b", { fontSize: 96 }),
  chapters: [aFormula],
});

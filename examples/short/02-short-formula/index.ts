import { AulaVideo, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import aFormula from "./a-formula.ts";

export default AulaVideo({
  base: method(),
  id: "short-formula",
  music: false,
  title: say`Short Formula`,
  theme,
  storyboard: `A test fixture: the second video of the section "Short" (examples/short/index.ts). It has one m.MathTex, so the page loads MathJax. The web tests play it to its end.`,
  chapters: [aFormula],
});

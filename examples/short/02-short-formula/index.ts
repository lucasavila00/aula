import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import aFormula from "./a-formula.ts";

export default defineProject({
  id: "short-formula",
  music: false,
  title: "Short Formula",
  theme,
  storyboard: `A test fixture: the second video of the section "Short" (examples/short/index.ts). It has one m.MathTex, so the page loads MathJax. The web tests play it to its end.`,
  chapters: [aFormula],
});

import { defineProject } from "@beff/aula";
import equityAsAFormula from "./equity-as-a-formula.ts";

export default defineProject({
  title: "Equity Formula",
  article: "packages/aula/README.md",
  storyboard: `A tiny example of formulas: m.MathTex, setColorByTex and TransformMatchingTex. Colours: assets green, liabilities blue, equity gold.`,
  chapters: [equityAsAFormula],
});

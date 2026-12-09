import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import equityAsAFormula from "./equity-as-a-formula.ts";

export default defineProject({
  id: "equity-formula",
  music: false,
  title: "Equity Formula",
  theme,
  storyboard: `A tiny example of formulas: m.MathTex, setColorByTex and TransformMatchingTex. Colours: assets green, liabilities blue, equity gold.`,
  chapters: [equityAsAFormula],
});

import { AulaVideo, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import equityAsAFormula from "./equity-as-a-formula.ts";

export default AulaVideo({
  base: method(),
  id: "equity-formula",
  music: false,
  title: say`Equity Formula`,
  theme,
  storyboard: `A tiny example of formulas: m.MathTex, setColorByTex and TransformMatchingTex. Colours: assets green, liabilities blue, equity gold.`,
  chapters: [equityAsAFormula],
});

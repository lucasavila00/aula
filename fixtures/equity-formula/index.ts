import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";

export default AulaVideo({
  id: "equity-formula",
  music: false,
  title: say`Equity Formula`,
  theme,
  storyboard: `A tiny example of formulas: m.MathTex, setColorByTex and TransformMatchingTex. Colours: assets green, liabilities blue, equity gold.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./equity-as-a-formula.ts")],
});

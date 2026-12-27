import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "equity-formula",
  linkId: "qCXTD9rV06MWfxi8ja2ClA",
  music: false,
  title: say`Equity Formula`,
  storyboard: `A tiny example of formulas: m.MathTex, setColorByTex and TransformMatchingTex. Colours: assets green, liabilities blue, equity gold.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./equity-as-a-formula.ts")],
});

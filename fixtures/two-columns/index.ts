import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "two-columns",
  music: false,
  title: say`Two Columns`,
  storyboard: `A tiny example project for tests: one balance sheet, a few seconds of video. Colours: assets teal, liabilities blue, equity gold.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-bank-in-two-columns.ts")],
});

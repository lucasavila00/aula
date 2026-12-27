import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "two-columns-draft",
  linkId: "yEaQdVvR4cYdhUBW6gerzA",
  music: false,
  title: say`Two Columns (draft)`,
  storyboard: `A tiny example project for tests: one balance sheet, a few seconds of video. Colours: assets teal, liabilities blue, equity gold.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-bank-in-two-columns.ts")],
});

import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "two-columns-draft",
  music: false,
  title: say`Two Columns (draft)`,
  theme,
  storyboard: `A tiny example project for tests: one balance sheet, a few seconds of video. Colours: assets teal, liabilities blue, equity gold.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-bank-in-two-columns.ts")],
});

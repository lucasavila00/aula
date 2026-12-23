import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "two-columns-draft",
  music: false,
  title: say`Two Columns (draft)`,
  // An animatic: its moves are open, so its slides would be empty.
  theme: m.mergeTheme(theme, { page: { slides: false } }),
  storyboard: `A tiny example project for tests: one balance sheet, a few seconds of video. Colours: assets teal, liabilities blue, equity gold.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-bank-in-two-columns.ts")],
});

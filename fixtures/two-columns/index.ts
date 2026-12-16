import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aBankInTwoColumns from "./a-bank-in-two-columns.ts";

export default AulaVideo({
  id: "two-columns",
  music: false,
  title: say`Two Columns`,
  theme,
  storyboard: `A tiny example project for tests: one balance sheet, a few seconds of video. Colours: assets teal, liabilities blue, equity gold.`,
  thumbnail: (theme) => m.Rectangle({ width: 8, height: 4, color: theme.picture.accent }),
  chapters: [aBankInTwoColumns],
});

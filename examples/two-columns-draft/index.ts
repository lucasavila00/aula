import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";
import aBankInTwoColumns from "./a-bank-in-two-columns.ts";

export default AulaVideo({
  id: "two-columns-draft",
  music: false,
  title: say`Two Columns (draft)`,
  theme,
  storyboard: `A tiny example project for tests: one balance sheet, a few seconds of video. Units are schematic. Colours: assets teal, liabilities blue, equity gold.`,
  chapters: [aBankInTwoColumns],
});

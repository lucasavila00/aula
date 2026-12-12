import { AulaVideo, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import aBankInTwoColumns from "./a-bank-in-two-columns.ts";

export default AulaVideo({
  base: method(),
  id: "two-columns",
  music: false,
  title: say`Two Columns`,
  theme,
  storyboard: `A tiny example project for tests: one balance sheet, a few seconds of video. Units are schematic. Colours: assets teal, liabilities blue, equity gold.`,
  chapters: [aBankInTwoColumns],
});

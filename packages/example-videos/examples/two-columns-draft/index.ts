import { defineProject } from "@beff/lonim";
import aBankInTwoColumns from "./a-bank-in-two-columns.ts";

export default defineProject({
  title: "Two Columns (draft)",
  article: "packages/lonim/README.md",
  storyboard: `A tiny example project for tests: one balance sheet, a few seconds of video. Units are schematic.`,
  sections: [aBankInTwoColumns],
});

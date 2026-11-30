import { defineProject } from "@beff/lonim";
import doubleTheSide from "./double-the-side.ts";

export default defineProject({
  title: "First Video (draft)",
  article: "packages/lonim/README.md",
  storyboard: `The script and the storyboard notes of the first example, with no animation code.`,
  chapters: [doubleTheSide],
});

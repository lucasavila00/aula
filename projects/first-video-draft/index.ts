import { defineProject } from "@beff/aula";
import doubleTheSide from "./double-the-side.ts";

export default defineProject({
  title: "First Video (draft)",
  article: "packages/aula/README.md",
  storyboard: `The script and the storyboard notes of the first example, with no animation code.`,
  chapters: [doubleTheSide],
});

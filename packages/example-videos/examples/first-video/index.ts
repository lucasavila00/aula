import { defineProject } from "@beff/lonim";
import doubleTheSide from "./double-the-side.ts";

export default defineProject({
  title: "First Video",
  article: "packages/lonim/README.md",
  storyboard: `A first example: one chapter that uses only m and the chapter calls. Yellow unit squares on the default background.`,
  chapters: [doubleTheSide],
});

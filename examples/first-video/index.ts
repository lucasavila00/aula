import { defineProject } from "@beff/aula";
import doubleTheSide from "./double-the-side.ts";

export default defineProject({
  title: "First Video",
  storyboard: `A first example: one chapter that uses only m and the chapter calls. Yellow unit squares on the default background.`,
  chapters: [doubleTheSide],
});

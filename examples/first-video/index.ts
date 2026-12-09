import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import doubleTheSide from "./double-the-side.ts";

export default defineProject({
  id: "first-video",
  music: false,
  title: "First Video",
  theme,
  storyboard: `A first example: one chapter that uses only m and the chapter calls. Yellow unit squares on the default background.`,
  chapters: [doubleTheSide],
});

import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import doubleTheSide from "./double-the-side.ts";

export default defineProject({
  id: "first-video-draft",
  music: false,
  title: "First Video (draft)",
  theme,
  storyboard: `The script and the storyboard notes of the first example, with no animation code.`,
  chapters: [doubleTheSide],
});

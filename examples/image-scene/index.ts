import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import picturesInAScene from "./pictures-in-a-scene.ts";

export default defineProject({
  music: false,
  title: "Image Scene",
  theme,
  storyboard: `An example of \`m.Image\`: pictures that are objects of a scene. The files are in \`pictures/\`: PNG, JPEG, WebP, GIF (its first frame) and SVG.`,
  chapters: [picturesInAScene],
});

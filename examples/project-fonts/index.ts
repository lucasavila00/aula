import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import fontsOnScreen from "./fonts-on-screen.ts";

export default defineProject({
  music: false,
  title: "Project Fonts",
  theme: { ...theme, headingFont: "Noto Serif", bodyFont: "Noto Serif" },
  fonts: [
    { family: "Noto Serif", path: "fonts/NotoSerif-Regular.ttf" },
    { family: "Noto Serif", weight: 700, path: "fonts/NotoSerif-Bold.ttf" },
    { family: "Noto Serif", style: "italic", path: "fonts/NotoSerif-Italic.woff2" },
  ],
  storyboard: `An example of project fonts: the files in \`fonts/\` (subsets of Noto Serif, SIL OFL, in \`fonts/OFL.txt\`) are one family. The theme draws the cards and every text in it, and a label uses the built-in Monospace family.`,
  chapters: [fontsOnScreen],
});

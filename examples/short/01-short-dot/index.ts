import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import aDot from "./a-dot.ts";

export default defineProject({
  id: "short-dot",
  music: false,
  title: "Short Dot",
  theme,
  storyboard: `A test fixture: the first video of the section "Short" (examples/short/index.ts). The web tests play it to its end with the real narrator and click "Next". Units are schematic.`,
  chapters: [aDot],
});

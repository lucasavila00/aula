import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import aDotAppears from "./a-dot-appears.ts";

export default defineProject({
  music: false,
  title: "Start Here",
  theme,
  storyboard: `A test fixture of a playlist: the first video of the section "Playlist" (the folder examples/playlist/). The web tests play it to its end and click "Next". Units are schematic.`,
  chapters: [aDotAppears],
});

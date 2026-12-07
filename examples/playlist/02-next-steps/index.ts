import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import aDotMoves from "./a-dot-moves.ts";

export default defineProject({
  music: false,
  title: "Next Steps",
  theme,
  storyboard: `A test fixture of a playlist: the second video of the section "Playlist" (the folder examples/playlist/). Units are schematic.`,
  chapters: [aDotMoves],
});

import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";
import aDotMoves from "./a-dot-moves.ts";

export default AulaVideo({
  id: "next-steps",
  music: false,
  title: say`Next Steps`,
  theme,
  storyboard: `A test fixture of a series: the second video of the section "Series" (examples/series/index.ts). Units are schematic.`,
  chapters: [aDotMoves],
});

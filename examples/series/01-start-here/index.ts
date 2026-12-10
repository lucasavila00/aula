import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";
import aDotAppears from "./a-dot-appears.ts";

export default AulaVideo({
  id: "start-here",
  music: false,
  title: say`Start Here`,
  theme,
  storyboard: `A test fixture of a series: the first video of the section "Series" (examples/series/index.ts). Units are schematic.`,
  chapters: [aDotAppears],
});

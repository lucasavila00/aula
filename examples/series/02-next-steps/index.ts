import { AulaVideo, m, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import aDotMoves from "./a-dot-moves.ts";

// Its theme turns the article off (#1261): its player has no view switch, and the site has no
// article page for it.
export default AulaVideo({
  base: method(),
  id: "next-steps",
  music: false,
  title: say`Next Steps`,
  theme: m.mergeTheme(theme, { page: { article: false } }),
  storyboard: `A test fixture of a series: the second video of the section "Series" (examples/series/index.ts). Units are schematic.`,
  chapters: [aDotMoves],
});

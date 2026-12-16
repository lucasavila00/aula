import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aDotMoves from "./a-dot-moves.ts";

// Its theme turns the article off (#1261): its player has no view switch, and the site has no
// article page for it.
export default AulaVideo({
  id: "next-steps",
  music: false,
  title: say`Next Steps`,
  theme: m.mergeTheme(theme, { page: { article: false } }),
  storyboard: `A test fixture of a series: the second video of the section "Series" (fixtures/series/index.ts).`,
  thumbnail: (theme) => m.Arrow([-3, 0], [3, 0], { color: theme.picture.accent }),
  chapters: [aDotMoves],
});

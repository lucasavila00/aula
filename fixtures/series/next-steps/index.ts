import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "next-steps",
  music: false,
  title: say`Next Steps`,
  theme,
  storyboard: `A test fixture of a series: the second video of the section "Series" (fixtures/series/index.ts).`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-dot-moves.ts")],
});

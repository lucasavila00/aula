import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "start-here",
  music: false,
  title: say`Start Here`,
  theme,
  storyboard: `A test fixture of a series: the first video of the section "Series" (fixtures/series/index.ts).`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-dot-appears.ts")],
});

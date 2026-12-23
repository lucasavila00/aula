import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "one-frame-streak",
  music: false,
  title: say`One Frame Streak`,
  theme,
  storyboard: `A test fixture of issue #338: a cup grows by a pure scale, then morphs into a cup of another shape.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-cup-shrinks.ts")],
});

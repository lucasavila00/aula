import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "short-dot",
  music: false,
  title: say`Short Dot`,
  theme,
  storyboard: `A test fixture: the first video of the section "Short" (fixtures/index.ts). The web tests play it to its end with the real narrator.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-dot.ts")],
});

import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";
import aDot from "./a-dot.ts";

export default AulaVideo({
  id: "short-dot",
  music: false,
  title: say`Short Dot`,
  theme,
  storyboard: `A test fixture: the first video of the section "Short" (fixtures/short/index.ts). The web tests play it to its end with the real narrator and click "Next".`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [aDot],
});

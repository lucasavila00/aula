import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "first-video",
  music: false,
  title: say`First Video`,
  theme,
  storyboard: `A first fixture: one chapter that uses only m and the chapter calls. Yellow unit squares on the default background.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./double-the-side.ts")],
});

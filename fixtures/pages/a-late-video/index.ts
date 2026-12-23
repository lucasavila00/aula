import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "a-late-video",
  music: false,
  title: say`A Late Video Arrives Slowly`,
  theme,
  storyboard: `A test fixture: a short narrated video with no music bed.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-quiet-arrival.ts"),
    () => import("./a-steady-pace.ts"),
    () => import("./a-late-finish.ts"),
  ],
});

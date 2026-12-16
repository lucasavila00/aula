// A project with one chapter for each camera mode, and one chapter with no camera
// (timeline-camera.test.ts).
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "camera",
  music: false,
  title: say`Camera modes`,
  theme,
  chapters: [
    () => import("./push-in.ts"),
    () => import("./drift.ts"),
    () => import("./breathe.ts"),
    () => import("./off.ts"),
    () => import("./none.ts"),
  ],
});

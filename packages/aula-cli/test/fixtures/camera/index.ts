// A project with one chapter for each camera mode, and one chapter with no camera
// (timeline-camera.test.ts).
import { AulaVideo, say } from "@beff/aula";
import breathe from "./breathe.ts";
import drift from "./drift.ts";
import none from "./none.ts";
import off from "./off.ts";
import pushIn from "./push-in.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "camera",
  music: false,
  title: say`Camera modes`,
  theme,
  chapters: [pushIn, drift, breathe, off, none],
});

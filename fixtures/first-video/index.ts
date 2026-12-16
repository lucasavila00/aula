import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";
import doubleTheSide from "./double-the-side.ts";

export default AulaVideo({
  id: "first-video",
  music: false,
  title: say`First Video`,
  theme,
  storyboard: `A first fixture: one chapter that uses only m and the chapter calls. Yellow unit squares on the default background.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [doubleTheSide],
});

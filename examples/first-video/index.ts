import { AulaVideo, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import doubleTheSide from "./double-the-side.ts";

export default AulaVideo({
  base: method(),
  id: "first-video",
  music: false,
  title: say`First Video`,
  theme,
  storyboard: `A first example: one chapter that uses only m and the chapter calls. Yellow unit squares on the default background.`,
  chapters: [doubleTheSide],
});

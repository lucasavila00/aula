import { AulaVideo, m, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import doubleTheSide from "./double-the-side.ts";

export default AulaVideo({
  base: method(),
  id: "first-video-draft",
  music: false,
  title: say`First Video (draft)`,
  // An animatic: its moves are open, so its slides would be empty.
  theme: m.mergeTheme(theme, { page: { slides: false } }),
  storyboard: `The script and the storyboard notes of the first example, with no animation code.`,
  chapters: [doubleTheSide],
});

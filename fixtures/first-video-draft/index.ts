import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import doubleTheSide from "./double-the-side.ts";

export default AulaVideo({
  id: "first-video-draft",
  music: false,
  title: say`First Video (draft)`,
  // An animatic: its moves are open, so its slides would be empty.
  theme: m.mergeTheme(theme, { page: { slides: false } }),
  storyboard: `The script and the storyboard notes of the first fixture, with no animation code.`,
  thumbnail: (theme) => m.Square({ sideLength: 2, color: theme.picture.accent }),
  chapters: [doubleTheSide],
});

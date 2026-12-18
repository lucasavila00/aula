import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";

export default AulaVideo({
  id: "counter",
  music: false,
  title: say`Counter`,
  theme,
  storyboard: `A test fixture: numbers that count in place. A counter is one text that stays on screen while its value changes.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-number-counts.ts")],
});

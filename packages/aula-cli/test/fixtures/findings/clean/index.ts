// A video with no finding: the check of the project has no line for it.
import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "clean",
  music: false,
  title: say`Clean`,
  chapters: [() => import("./words.ts")],
});

// A video with no finding: the check of the repository has no line for it.
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "clean",
  music: false,
  title: say`Clean`,
  theme,
  chapters: [() => import("./words.ts")],
});

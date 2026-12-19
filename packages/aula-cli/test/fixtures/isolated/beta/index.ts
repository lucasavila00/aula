import { AulaVideo, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "beta",
  music: false,
  title: say`Beta`,
  theme,
  chapters: [() => import("./chapter.ts")],
});

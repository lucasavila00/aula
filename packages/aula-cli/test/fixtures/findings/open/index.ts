// A video with an open move: a show with no code.
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "open",
  music: false,
  title: say`Open`,
  theme,
  chapters: [() => import("./move.ts")],
});

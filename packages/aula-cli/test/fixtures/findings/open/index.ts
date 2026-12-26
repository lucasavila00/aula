// A video with an open move: a show with no code.
import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "open",
  music: false,
  title: say`Open`,
  chapters: [() => import("./move.ts")],
});

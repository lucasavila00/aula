// A project with one chapter that does not load.
import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "unloaded",
  music: false,
  title: say`Unloaded`,
  chapters: [() => import("./good.ts"), () => import("./broken.ts")],
});

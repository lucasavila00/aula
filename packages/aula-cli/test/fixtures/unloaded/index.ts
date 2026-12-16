// A project with one chapter that does not load (unloaded.test.ts).
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "unloaded",
  music: false,
  title: say`Unloaded`,
  theme,
  chapters: [() => import("./good.ts"), () => import("./broken.ts")],
});

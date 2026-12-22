// A project with one chapter that does not load.
import { AulaVideo, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "unloaded",
  music: false,
  title: say`Unloaded`,
  theme,
  chapters: [() => import("./good.ts"), () => import("./broken.ts")],
});

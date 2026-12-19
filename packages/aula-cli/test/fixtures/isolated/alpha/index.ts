import { AulaVideo, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "alpha",
  music: false,
  title: say`Alpha`,
  theme,
  chapters: [() => import("./good.ts"), () => import("./unimported.ts")],
});

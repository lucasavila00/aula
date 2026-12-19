import { AulaVideo, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "ok",
  music: false,
  title: say`Ok`,
  theme,
  chapters: [],
});

// A project whose title has two bad `pronounce` words.
import { AulaVideo, pronounce, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "bad-title",
  music: false,
  title: say`The ${pronounce("lead pipes", { say: "led pipes" })} of ${pronounce("GB", { say: " " })}`,
  theme,
  chapters: [],
});

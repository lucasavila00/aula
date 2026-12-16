// A project with a paragraph that is too long to narrate (narration-limit.test.ts).
import { AulaVideo, say } from "@beff/aula";
import long from "./long.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "long-paragraph",
  music: false,
  title: say`Long`,
  theme,
  chapters: [long],
});

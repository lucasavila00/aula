// A project whose words the narrator speaks as more words than are written (word-count.test.ts).
import { AulaVideo, say } from "@beff/aula";
import spoken from "./spoken.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  id: "word-count",
  music: false,
  title: say`Word counts`,
  theme,
  chapters: [spoken],
});

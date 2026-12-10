import { AulaVideo, say } from "@beff/aula";
import { theme } from "../theme.ts";

export default AulaVideo({
  id: "bad",
  music: false,
  title: say`Bad`,
  theme,
  lexicon: { "two words": { say: "no" } },
  chapters: [],
});

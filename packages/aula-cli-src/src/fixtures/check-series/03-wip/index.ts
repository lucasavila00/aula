import { AulaVideo, say } from "@beff/aula";
import { theme } from "../theme.ts";

export default AulaVideo({
  id: "wip",
  music: false,
  title: say`Wip`,
  theme,
  draft: true,
  lexicon: { "also bad": { say: "no" } },
  chapters: [],
});

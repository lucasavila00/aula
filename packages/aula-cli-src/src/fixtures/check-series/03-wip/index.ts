import { AulaVideo, m } from "@beff/aula";
import { theme } from "../theme.ts";

export default AulaVideo({
  id: "wip",
  music: false,
  title: "Wip",
  theme: m.mergeTheme(theme, { narration: { lexicon: { "also bad": { say: "no" } } } }),
  draft: true,
  chapters: [],
});

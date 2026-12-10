import { AulaVideo, m } from "@beff/aula";
import { theme } from "../theme.ts";

export default AulaVideo({
  id: "bad",
  music: false,
  title: "Bad",
  theme: m.mergeTheme(theme, { narration: { lexicon: { "two words": { say: "no" } } } }),
  chapters: [],
});

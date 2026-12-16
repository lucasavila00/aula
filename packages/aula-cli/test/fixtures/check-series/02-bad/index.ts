import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../theme.ts";

export default AulaVideo({
  thumbnail: () => m.Circle(),
  id: "bad",
  music: false,
  title: say`Bad`,
  theme: m.mergeTheme(theme, { narration: { lexicon: { "two words": { say: "no" } } } }),
  chapters: [],
});

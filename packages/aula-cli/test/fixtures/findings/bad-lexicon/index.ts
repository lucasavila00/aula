import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "bad-lexicon",
  music: false,
  title: say`Bad lexicon`,
  theme: m.mergeTheme(theme, { narration: { lexicon: { "two words": { say: "no" } } } }),
  chapters: [],
});

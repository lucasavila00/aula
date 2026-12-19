import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "bad",
  music: false,
  title: say`Bad`,
  theme: m.mergeTheme(theme, { narration: { lexicon: { "two words": { say: "no" } } } }),
  chapters: [],
});

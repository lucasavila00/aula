import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "wip",
  music: false,
  title: say`Wip`,
  theme: m.mergeTheme(theme, { narration: { lexicon: { "also bad": { say: "no" } } } }),
  draft: true,
  chapters: [],
});

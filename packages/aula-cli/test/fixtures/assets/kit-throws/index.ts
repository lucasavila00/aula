// A kit in node_modules whose card throws on the title card (the test installs the kit from
// ../kit-src).
import { AulaVideo, m, say } from "@beff/aula";
// @ts-expect-error -- the test installs the kit in node_modules before it loads the project
import { throwing } from "asset-error-kit";
import { theme } from "../../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => m.Circle(),
  id: "kit-throws",
  music: false,
  title: say`A card that throws`,
  theme: m.mergeTheme(theme, { picture: { card: throwing } }),
  chapters: [],
});

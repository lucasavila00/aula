// A kit in node_modules whose module imports a file that the kit does not have (the test installs
// the kit from ../kit-src).
import { AulaVideo, m, say } from "@beff/aula";
// @ts-expect-error -- the test installs the kit in node_modules before it loads the project
import { missingLogo } from "asset-error-kit/missing";
import { theme } from "../../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => m.Circle(),
  id: "kit-missing",
  music: false,
  title: say`A missing kit file`,
  theme: m.mergeTheme(theme, { picture: { card: missingLogo } }),
  chapters: [],
});

// A kit in node_modules whose card draws a file that the kit does not have (the test installs
// the kit from ../kit-src).
import { AulaVideo, m, say } from "@beff/aula";
// @ts-expect-error -- the test installs the kit in node_modules before it loads the project
import { missingLogo } from "asset-error-kit";
import { theme } from "../../errors/theme.ts";

export default AulaVideo({
  id: "kit-missing",
  music: false,
  title: say`A missing kit file`,
  theme: m.mergeTheme(theme, { picture: { card: missingLogo } }),
  chapters: [],
});

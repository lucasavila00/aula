// A kit in node_modules whose card draws a file that the kit does not have (the test installs
// the kit from ../kit-src).
import { defineProject } from "@beff/aula";
// @ts-expect-error -- the test installs the kit in node_modules before it loads the project
import { missingLogo } from "asset-error-kit";
import { theme } from "../../errors/theme.ts";

export default defineProject({
  id: "kit-missing",
  music: false,
  title: "A missing kit file",
  theme,
  card: missingLogo,
  chapters: [],
});

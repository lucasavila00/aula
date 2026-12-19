import { AulaSeries } from "@beff/aula";
import intro from "../intro/index.ts";
import outro from "../outro/index.ts";

// The shape of #1426 with the mode of #1409: the theme of the method once, in this repository's
// theme.ts (#1433), and `"warningsAreErrors": true` in this repository's aula.json (#1652); neither
// video gives either.
export default AulaSeries({
  id: "strict-playlist",
  title: "Strict playlist",
  videos: [intro, outro],
});

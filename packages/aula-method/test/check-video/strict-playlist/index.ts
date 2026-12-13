import { AulaSeries } from "@beff/aula";
import intro from "../intro/index.ts";
import outro from "../outro/index.ts";

// The shape of #1426 with the mode of #1409: the theme of the method once, in this root's
// theme.ts (#1433), and `warningsAreErrors: true` once, on the series root; neither video
// gives either.
export default AulaSeries({
  id: "strict-playlist",
  title: "Strict playlist",
  warningsAreErrors: true,
  videos: [intro, outro],
});

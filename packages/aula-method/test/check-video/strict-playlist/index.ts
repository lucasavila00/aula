import { AulaSeries } from "@beff/aula";
import { method } from "../../../src/index.ts";
import intro from "../intro/index.ts";
import outro from "../outro/index.ts";

// The shape of #1426 with the mode of #1409: `base: method()` and `warningsAreErrors: true`
// once, on the series root; neither video gives either.
export default AulaSeries({
  id: "strict-playlist",
  title: "Strict playlist",
  base: method(),
  warningsAreErrors: true,
  videos: [intro, outro],
});

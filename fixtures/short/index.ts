import { AulaSeries } from "@beff/aula";
import shortDot from "./01-short-dot/index.ts";
import shortFormula from "./02-short-formula/index.ts";

// Test fixtures: two videos of a few seconds, each with one sentence.
// The web tests play each one to its end in real time (packages/web-tests/tests/site.spec.ts), so a
// short video is a short test. fixtures/index.ts lists this series in its library.
export default AulaSeries({
  id: "short",
  title: "Short",
  description: "Two videos of a few seconds, each with one sentence.",
  videos: [shortDot, shortFormula],
});

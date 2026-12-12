import { AulaSeries } from "@beff/aula";
import { method } from "@beff/aula-method";
import startHere from "./01-start-here/index.ts";
import nextSteps from "./02-next-steps/index.ts";
import wip from "./03-wip/index.ts";

// A nested series: the section "Series" of examples/index.ts. The order is the order of `videos`.
export default AulaSeries({
  id: "series",
  title: "Series",
  base: method(),
  videos: [startHere, nextSteps, wip],
});

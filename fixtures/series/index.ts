import { AulaSeries } from "@beff/aula";
import startHere from "./01-start-here/index.ts";
import nextSteps from "./02-next-steps/index.ts";
import wip from "./03-wip/index.ts";

// A nested series: the section "Series" of fixtures/index.ts. The order is the order of `videos`.
export default AulaSeries({
  id: "series",
  title: "Series",
  videos: [startHere, nextSteps, wip],
});

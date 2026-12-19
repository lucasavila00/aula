import { AulaSeries } from "@beff/aula";
import startHere from "./01-start-here/index.ts";
import nextSteps from "./02-next-steps/index.ts";
import wip from "./03-wip/index.ts";

// A series of fixtures/index.ts, and a repository of its own. The order is the order of `videos`.
export default AulaSeries({
  id: "series",
  title: "Series",
  description: "A series of two videos and a draft.",
  videos: [startHere, nextSteps, wip],
});

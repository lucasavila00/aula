import { defineSeries } from "@beff/aula";
import startHere from "./01-start-here/index.ts";
import nextSteps from "./02-next-steps/index.ts";
import wip from "./03-wip/index.ts";

// A nested series: the section "Series" of examples/index.ts. The order is the order of `sections`.
export default defineSeries({ id: "series", title: "Series", sections: [startHere, nextSteps, wip] });

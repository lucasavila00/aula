import { defineSeries } from "@beff/aula";
import ok from "./01-ok/index.ts";
import bad from "./02-bad/index.ts";
import wip from "./03-wip/index.ts";

// The order of the code, not of the folder names: 02-bad comes before 01-ok.
export default defineSeries({ id: "check-series", title: "Check series", sections: [bad, ok, wip] });

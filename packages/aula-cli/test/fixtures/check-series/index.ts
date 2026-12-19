import { AulaSeries } from "@beff/aula";
import ok from "./ok/index.ts";
import bad from "./bad/index.ts";
import wip from "./wip/index.ts";

// The order of the code, not of the folder names: bad comes before ok.
export default AulaSeries({ id: "check-series", title: "Check series", videos: [bad, ok, wip] });

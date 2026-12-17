// A series of two videos (isolation.test.ts): each part of `beta` throws when it loads, and
// `alpha` has one chapter that throws when it loads.
import { AulaSeries } from "@beff/aula";
import alpha from "./alpha/index.ts";
import beta from "./beta/index.ts";

export default AulaSeries({ id: "isolated", title: "Isolated", videos: [alpha, beta] });

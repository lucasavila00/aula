import { AulaSeries } from "@beff/aula";
import { method } from "../../../src/index.ts";
import intro from "../intro/index.ts";
import outro from "../outro/index.ts";

// The shape of #1426: `base: method()` once, on the series root; neither video gives a base.
export default AulaSeries({ id: "playlist", title: "Playlist", base: method(), videos: [intro, outro] });

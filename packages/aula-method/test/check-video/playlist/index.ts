import { AulaSeries } from "@beff/aula";
import intro from "../intro/index.ts";
import outro from "../outro/index.ts";

// The shape of #1426: the theme of the method once, in this root's theme.ts (#1433); neither
// video gives a theme part of its own for it.
export default AulaSeries({ id: "playlist", title: "Playlist", videos: [intro, outro] });

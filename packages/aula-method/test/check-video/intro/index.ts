import { AulaVideo, say } from "@beff/aula";
import one from "./one.ts";
import two from "./two.ts";

// No theme of its own: a check loaded from its series gets the root theme (the method) from
// the playlist's theme.ts; a check of this folder alone has no root theme.
export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "intro",
  music: false,
  title: say`Intro`,
  storyboard: "x",
  chapters: [() => import("./one.ts"), () => import("./two.ts")],
});

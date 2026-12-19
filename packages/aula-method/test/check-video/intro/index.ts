import { AulaVideo, say } from "@beff/aula";

// No theme of its own: a check loaded from its series gets the repository theme (the method) from
// the playlist's theme.ts; a check of this folder alone has no repository theme.
export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "intro",
  music: false,
  title: say`Intro`,
  storyboard: "x",
  chapters: [() => import("./one.ts"), () => import("./two.ts")],
});

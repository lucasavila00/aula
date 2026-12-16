import { AulaVideo, say } from "@beff/aula";

// No theme of its own: a check loaded from its series gets the root theme (the method) from
// the playlist's theme.ts; a check of this folder alone has no root theme.
export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "outro",
  music: false,
  title: say`Outro`,
  storyboard: "x",
  chapters: [() => import("./one.ts")],
});

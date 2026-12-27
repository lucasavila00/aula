import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "window",
  music: false,
  title: say`Window`,
  storyboard: `A window (\`s.zoomedDisplay\`) shows a part of the picture larger, and then the camera goes close.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-window-on-a-part.ts")],
});

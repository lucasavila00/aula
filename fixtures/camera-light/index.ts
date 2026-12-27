import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "camera-light",
  music: false,
  title: say`Camera light`,
  storyboard: `The light of the camera goes from one part of a picture to the next one, and then the focus.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./light-on-the-parts.ts"), () => import("./focus-on-a-part.ts")],
});

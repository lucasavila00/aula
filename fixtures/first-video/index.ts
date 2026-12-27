import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "first-video",
  linkId: "ITzFgZG3dHjaoMiy0VBbgA",
  music: false,
  title: say`First Video`,
  storyboard: `A first fixture: one chapter that uses only m and the chapter calls. Yellow unit squares on the default background.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./double-the-side.ts")],
});

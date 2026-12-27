import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "zoomed-camera",
  linkId: "JROaCZJhB2mAeO5bidk6lA",
  music: false,
  title: say`Zoomed camera`,
  storyboard: `The zoomed camera shows a part of the picture a second time, larger, and then the camera goes close.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./zoomed-camera-on-a-part.ts")],
});

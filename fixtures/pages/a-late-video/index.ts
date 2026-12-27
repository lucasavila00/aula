import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "a-late-video",
  linkId: "yGG7Bof_inrdfttT-xwl9g",
  music: false,
  title: say`A Late Video Arrives Slowly`,
  storyboard: `A test fixture: a short narrated video with no music bed.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-quiet-arrival.ts"),
    () => import("./a-steady-pace.ts"),
    () => import("./a-late-finish.ts"),
  ],
});

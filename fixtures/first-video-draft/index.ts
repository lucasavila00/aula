import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "first-video-draft",
  linkId: "fYgyr-VYK5zyH2NbDMw2ZA",
  music: false,
  title: say`First Video (draft)`,
  storyboard: `The script and the storyboard notes of the first fixture, with no animation code.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./double-the-side.ts")],
});

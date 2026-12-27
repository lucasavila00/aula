import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "a-second-music-video",
  linkId: "jmLLKxruGGXYKbMRQDph2Q",
  music: { seed: "a-second-music-video" },
  title: say`A Second Music Video`,
  storyboard: `A test fixture: a second narrated video with a music bed and four chapters.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-workshop-begins.ts"),
    () => import("./tools-on-the-bench.ts"),
    () => import("./frames-and-joints.ts"),
    () => import("./the-finished-work.ts"),
  ],
});

import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "one-frame-streak",
  music: false,
  title: say`One Frame Streak`,
  storyboard: `A test fixture of issue #338: a cup grows by a pure scale, then morphs into a cup of another shape.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-cup-shrinks.ts")],
});

import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "short-dot",
  linkId: "VRLNl_1BQwfWA2516QWFvA",
  music: false,
  title: say`Short Dot`,
  storyboard: `A test fixture: the first video of the section "Short" (fixtures/index.ts). The web tests play it to its end with the real narrator.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-dot.ts")],
});

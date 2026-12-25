import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";

export default AulaVideo({
  id: "next-steps",
  music: false,
  title: say`Next Steps`,
  theme,
  storyboard: `A test fixture of a playlist: the second video of the section "Playlist" (fixtures/playlist/index.ts).`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-dot-moves.ts")],
});

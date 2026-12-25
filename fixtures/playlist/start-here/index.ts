import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";

export default AulaVideo({
  id: "start-here",
  music: false,
  title: say`Start Here`,
  theme,
  storyboard: `A test fixture of a playlist: the first video of the section "Playlist" (fixtures/playlist/index.ts).`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-dot-appears.ts")],
});

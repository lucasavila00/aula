import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "start-here",
  linkId: "hrrYl46D4PDcpeWopWX09g",
  music: false,
  title: say`Start Here`,
  storyboard: `A test fixture of a playlist: the first video of the section "Playlist" (fixtures/playlist/index.ts).`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-dot-appears.ts")],
});

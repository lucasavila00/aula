import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "next-steps",
  linkId: "qiAsnvRjh6_FxKaKuKuRJg",
  music: false,
  title: say`Next Steps`,
  storyboard: `A test fixture of a playlist: the second video of the section "Playlist" (fixtures/playlist/index.ts).`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-dot-moves.ts")],
});

// A repository whose one video is a draft (check-series.test.ts).
import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "wip",
  music: false,
  title: say`Wip`,
  draft: true,
  chapters: [],
});

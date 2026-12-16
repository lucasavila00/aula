// A root whose one video is a draft (check-series.test.ts).
import { AulaVideo, m, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => m.Circle(),
  id: "wip",
  music: false,
  title: say`Wip`,
  draft: true,
  chapters: [],
});

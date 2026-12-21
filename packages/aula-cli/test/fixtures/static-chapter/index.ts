// A repository whose chapter comes in with an import statement: the entry of the site would load it
// (`chapter-static-import`, check-series.test.ts and build.test.ts).
import { AulaVideo, say } from "@beff/aula";
import chapter from "./chapter.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "static-chapter",
  music: false,
  title: say`Static chapter`,
  chapters: [() => Promise.resolve({ default: chapter })],
});

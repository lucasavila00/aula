import { AulaVideo, say } from "@beff/aula";

import chapter from "./chapter.ts";

/** A one-chapter fixture for kit tests of the rules of the method (`aula check --json`). Its
 * root theme is the method (this folder's theme.ts, #1433). */
export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "fixture",
  music: false,
  title: say`Method fixture`,
  storyboard: `One yellow square. The paragraph has no mechanism, so aula check warns.`,
  chapters: [chapter],
});

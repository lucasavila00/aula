import { AulaVideo, say } from "@beff/aula";

import { method } from "../../src/index.ts";
import chapter from "./chapter.ts";

/** A one-chapter fixture for kit tests of the rules of the method (`aula check --json`). */
export default AulaVideo({
  id: "fixture",
  base: method(),
  music: false,
  title: say`Method fixture`,
  storyboard: `One yellow square. The paragraph has no mechanism, so aula check warns.`,
  chapters: [chapter],
});

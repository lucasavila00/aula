import { defineProject } from "@beff/aula";

import chapter from "./chapter.ts";

/** A one-chapter fixture for kit tests of paragraph checks (`aula check --json`). */
export default defineProject({
  id: "fixture",
  music: false,
  title: "Method fixture",
  storyboard: `One yellow square. The paragraph has no mechanism, so aula check warns.`,
  chapters: [chapter],
});

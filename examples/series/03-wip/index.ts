import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import aDotAppears from "./a-dot-appears.ts";

export default defineProject({
  id: "wip",
  music: false,
  title: "WIP Draft",
  theme,
  draft: true,
  storyboard: `A draft video in the series fixture: defineProject({ id: "wip", draft: true }). aula check, aula web and aula site skip it unless you pass --include-drafts.`,
  chapters: [aDotAppears],
});

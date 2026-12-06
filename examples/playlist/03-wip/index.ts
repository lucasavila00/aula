import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import aDotAppears from "./a-dot-appears.ts";

export default defineProject({
  title: "WIP Draft",
  theme,
  draft: true,
  storyboard: `A draft project in the playlist fixture: defineProject({ draft: true }). aula web, aula site and aula check examples/playlist leave it out of the list; aula check examples/playlist/03-wip still runs on it.`,
  chapters: [aDotAppears],
});

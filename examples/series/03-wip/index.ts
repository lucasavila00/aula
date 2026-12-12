import { AulaVideo, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import aDotAppears from "./a-dot-appears.ts";

export default AulaVideo({
  base: method(),
  id: "wip",
  music: false,
  title: say`WIP Draft`,
  theme,
  draft: true,
  storyboard: `A draft video in the series fixture: AulaVideo({ id: "wip", draft: true }). aula check, aula web and aula site skip it unless you pass --include-drafts.`,
  chapters: [aDotAppears],
});

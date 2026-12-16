import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aDotAppears from "./a-dot-appears.ts";

export default AulaVideo({
  id: "wip",
  music: false,
  title: say`WIP Draft`,
  theme,
  draft: true,
  storyboard: `A draft video in the series fixture: AulaVideo({ id: "wip", draft: true }). aula check, aula web and aula site skip it unless you pass --include-drafts.`,
  thumbnail: (theme) => m.Sector({ radius: 2, color: theme.picture.accent }),
  chapters: [aDotAppears],
});

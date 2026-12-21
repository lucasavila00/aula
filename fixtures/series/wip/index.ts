import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";

export default AulaVideo({
  id: "wip",
  music: false,
  title: say`WIP Draft`,
  theme,
  draft: true,
  storyboard: `A draft video in the series fixture: AulaVideo({ id: "wip", draft: true }). aula check, aula dev and aula build skip it unless you pass --include-drafts.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-dot-appears.ts")],
});

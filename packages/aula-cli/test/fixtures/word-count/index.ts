// A project whose words the narrator speaks as more words than are written (word-count.test.ts),
// with a rule that reports the facts of the clock.
import { AulaVideo, say } from "@beff/aula";
import spoken from "./spoken.ts";
import { theme } from "../errors/theme.ts";
import { clock } from "../rules.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "word-count",
  music: false,
  title: say`Word counts`,
  theme: { ...theme, ruleSet: [clock] },
  chapters: [() => import("./spoken.ts")],
});

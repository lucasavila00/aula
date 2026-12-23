import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";

// A video of the repository: it turns off `slow-move` of the repository theme, so its slow fade is clean
// when `aula check` runs. The test of this fixture proves that the chapter warns with no such
// setting.
export default AulaVideo({
  id: "rule-off",
  music: false,
  title: say`Rule off`,
  theme: m.mergeTheme(theme, { rules: { "slow-move": "off" } }),
  storyboard: `One yellow square that fades in slowly: the slow-move rule of the method warns on a move that runs three times its length in Manim, and this video turns the rule off.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./one.ts")],
});

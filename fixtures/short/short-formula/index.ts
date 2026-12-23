import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "short-formula",
  music: false,
  title: say`Short Formula`,
  theme,
  storyboard: `A test fixture: the second video of the section "Short" (fixtures/index.ts). It has one m.MathTex, so the page loads MathJax. The web tests play it to its end.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-formula.ts")],
});

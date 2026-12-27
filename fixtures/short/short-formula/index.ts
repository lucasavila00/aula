import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "short-formula",
  linkId: "kyGtpO6lsyjSNT2OEqUSMQ",
  music: false,
  title: say`Short Formula`,
  storyboard: `A test fixture: the second video of the section "Short" (fixtures/index.ts). It has one m.MathTex, so the page loads MathJax. The web tests play it to its end.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-formula.ts")],
});

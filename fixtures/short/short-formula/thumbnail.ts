// A test fixture: the second video of the section "Short" (fixtures/aula.json). It has one m.MathTex, so the page loads MathJax. The web tests play it to its end.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail(() => m.MathTex("a + b", { fontSize: 96 }));

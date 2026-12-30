// A test fixture: the second video of the section "Short" (fixtures/aula.json). It has one m.MathTex, so the page loads MathJax. The web tests play it to its end.
import { AulaDrawing, m } from "@beff/aula";

export default AulaDrawing(() => m.MathTex("a + b", { fontSize: 96 }));

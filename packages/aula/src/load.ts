// `loadEngine` of @beff/aula: the engine component and MathJax, as the CLI loads them before it
// runs chapter code. Mobject, `MathTex` and `Tex` constructors are sync, so they cannot await a
// load: one await of `loadEngine()` makes all of them work. MathJax is its own chunk, imported by
// this call (`loadTex` of aula-engine), not by an import of @beff/aula.
import { loadEngine as loadEngineComponent, loadTex } from "aula-engine";

/** Loads the engine and MathJax, once; each later call waits for the same load. Await it before
 * the first Mobject (`m.Rectangle`, `m.MathTex`, …). */
export async function loadEngine(): Promise<void> {
  await Promise.all([loadEngineComponent(), loadTex()]);
}

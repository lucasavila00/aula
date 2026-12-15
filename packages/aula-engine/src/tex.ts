// LaTeX to glyph paths for m.MathTex and m.Tex. MathJax lives in `tex-mathjax.ts` and is loaded
// with a dynamic `import()` (`loadTex`), as esbuild-wasm is loaded only for `.zip` bundles: a
// cold visit with no math does not pay for it (#626). Callers await `loadTex` before the sync
// chapter code that may construct formulas; `@beff/aula/vitest` awaits it for a kit's tests.
import { fault } from "./errors.ts";
import type { Glyph } from "./generated/interfaces/aula-engine-engine.js";

/** The function that draws formulas: its name starts each error. */
export type Formula = "MathTex" | "Tex";

type TexMathjax = typeof import("./tex-mathjax.ts");

let impl: TexMathjax | undefined | null;
let loading: Promise<void> | undefined | null;

/** Loads MathJax: on the first call only; every call gives the same promise. Await it before the
 * sync chapter code that may construct `MathTex`/`Tex` (as `loadEngine` before the engine). */
export function loadTex(): Promise<void> {
  loading ??= import("./tex-mathjax.ts").then((m) => {
    impl = m;
  });
  return loading;
}

/** The glyphs of each part of a formula of `name`, at `fontSize`, centred later by the engine;
 * `separators[i]` goes after part `i`. Tex reads the parts as text-mode LaTeX, MathTex as math.
 * A formula that does not parse throws a AulaError that names the part. */
export function texGlyphs(
  name: Formula,
  parts: readonly string[],
  separators: readonly string[],
  fontSize: number,
): Glyph[][] {
  if (impl == null) {
    fault("MathJax is not loaded", 'in a Vitest test, add "@beff/aula/vitest" to setupFiles');
  }
  return impl.texGlyphs(name, parts, separators, fontSize);
}

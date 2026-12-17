// LaTeX to glyph paths for m.MathTex and m.Tex. MathJax lives in `tex-mathjax.ts`, and it loads
// only when a formula needs it: a video or a test with no math does not pay for it (#626).
// `MathTex` and `Tex` are sync. In Node, `lazyTex` (node.ts) makes the first formula load
// MathJax with `require`. A browser has no sync load: there the caller awaits `loadTex` before
// the sync chapter code that may construct formulas.
import { fault } from "./errors.ts";
import type { Glyph } from "./generated/interfaces/aula-engine-engine.js";
import type { EngineClient } from "./load.ts";

/** The function that draws formulas: its name starts each error. */
export type Formula = "MathTex" | "Tex";

/** The module of MathJax. */
export type TexMathjax = typeof import("./tex-mathjax.ts");

let impl: TexMathjax | undefined | null;
let loading: Promise<void> | undefined | null;
let atFirstFormula: (() => TexMathjax) | undefined | null;

/** Loads MathJax: on the first call only; every call gives the same promise. Where there is no
 * sync load (a browser), await it before the sync chapter code that may construct `MathTex`/`Tex`. */
export function loadTex(): Promise<void> {
  loading ??= import("./tex-mathjax.ts").then((m) => {
    impl = m;
  });
  return loading;
}

/** Gives the sync load of MathJax, which the first formula calls (`lazyTex` of node.ts). */
export function useTexLoader(load: () => TexMathjax): void {
  atFirstFormula = load;
}

/** The glyphs of each part of a formula of `name`, at `fontSize`, centred later by the engine;
 * `separators[i]` goes after part `i`. Tex reads the parts as text-mode LaTeX, MathTex as math.
 * A formula that does not parse throws a AulaError that names the part. */
export function texGlyphs(
  client: EngineClient,
  name: Formula,
  parts: readonly string[],
  separators: readonly string[],
  fontSize: number,
): Glyph[][] {
  impl ??= atFirstFormula?.();
  if (impl == null) {
    fault("MathJax is not loaded", "in Node, make the engine with nodeEngine() of @beff/aula/node");
  }
  return impl.texGlyphs(
    {
      fontsId: () => client.engine.fontsId(),
      shapeText: (text, face) => client.engine.shapeText(text, face),
      fault,
    },
    name,
    parts,
    separators,
    fontSize,
  );
}

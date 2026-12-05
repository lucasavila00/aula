// LaTeX to glyph paths for m.MathTex and m.Tex. MathJax lives in `tex-mathjax.ts` and is loaded
// with a dynamic `import()` the first time a chapter needs TeX (`loadTex`), as esbuild-wasm is
// loaded only for `.zip` bundles: a video with no math does not pay for it (#626).
import type { Glyph } from "./generated/interfaces/aula-engine-engine.js";

export type { Glyph };

/** The function that draws formulas: its name starts each error. */
export type Formula = "MathTex" | "Tex";

/** The name of the error that `texGlyphs` throws when MathJax is not loaded yet. Async callers
 * (`loadTex`, then retry) catch it; sync callers await `loadTex` first (as for `loadEngine`). */
export const TEX_NOT_LOADED = "TexNotLoadedError";

type TexMathjax = typeof import("./tex-mathjax.ts");

let impl: TexMathjax | undefined;
let loading: Promise<void> | undefined;

/** True when `value` is the error of a `MathTex`/`Tex` call before `loadTex()` finished. */
export function isTexNotLoaded(value: unknown): value is Error {
  return value instanceof Error && value.name === TEX_NOT_LOADED;
}

/** Loads MathJax: on the first call only; every call gives the same promise. Call it before the
 * first `MathTex`/`Tex` in a sync path (tests, the CLI), or catch `isTexNotLoaded` and await it
 * (the web app, on the first chapter that needs TeX). */
export function loadTex(): Promise<void> {
  loading ??= import("./tex-mathjax.ts").then((m) => {
    impl = m;
  });
  return loading;
}

/** The glyphs of each part of a formula of `name`, at `fontSize`, centred later by the engine.
 * Tex reads the parts as text-mode LaTeX, MathTex as math. A formula that does not parse throws
 * a AulaError that names the part. Throws a `TexNotLoadedError` when MathJax is not loaded. */
export function texGlyphs(name: Formula, parts: readonly string[], separator: string, fontSize: number): Glyph[][] {
  if (impl === undefined) {
    void loadTex();
    const error = new Error("MathJax is not loaded");
    error.name = TEX_NOT_LOADED;
    throw error;
  }
  return impl.texGlyphs(name, parts, separator, fontSize);
}

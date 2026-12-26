// LaTeX to glyph paths for m.MathTex and m.Tex. MathJax lives in `tex-mathjax.ts`. The first formula of a run loads
// it, with the capability `tex`: a video with no formula does not need it. `MathTex` and `Tex` are sync, so the load
// is sync too.
import type { Capabilities, Capability } from "@beff/diy";

import { fault } from "./errors.ts";
import type { Glyph } from "./generated/interfaces/aula-engine-engine.js";
import { getEngine } from "./load.ts";
import { once, type RunStorageCapability } from "./run-storage.ts";
import type { MathjaxClient } from "./tex-mathjax.ts";

/** Draws formulas with MathJax. Each client has its own MathJax document and caches. */
export interface TexClient {
  /** The glyphs of each part of a formula of `name`, at `fontSize`, centred later by the engine;
   * `separators[i]` goes after part `i`. Tex reads the parts as text-mode LaTeX, MathTex as math.
   * The engine of the open run shapes the text parts. A formula that does not parse throws a
   * AulaError that names the part. */
  texGlyphs(
    name: "MathTex" | "Tex",
    parts: readonly string[],
    separators: readonly string[],
    fontSize: number,
  ): Glyph[][];
}

/** Loads MathJax and makes a new client of it for the engine of the run (`getTexMemoized` calls it one time). */
export type TexCapability = Capability<"tex", (capabilities: Capabilities<RunStorageCapability>) => TexClient>;

/** The client of `mathjax`: the engine of each call shapes the text parts, and its errors are AulaErrors. */
export function texClientOf(capabilities: Capabilities<RunStorageCapability>, mathjax: MathjaxClient): TexClient {
  return {
    texGlyphs: (name, parts, separators, fontSize) =>
      mathjax.texGlyphs(
        {
          fontsId: () => getEngine(capabilities).engine.fontsId(),
          shapeText: (text, face) => getEngine(capabilities).engine.shapeText(text, face),
          fault,
        },
        name,
        parts,
        separators,
        fontSize,
      ),
  };
}

/** The MathJax client of the run: it loads one time, on the first call. */
export function getTexMemoized(capabilities: Capabilities<RunStorageCapability | TexCapability>): TexClient {
  return once(capabilities, "tex", () => capabilities.tex(capabilities));
}

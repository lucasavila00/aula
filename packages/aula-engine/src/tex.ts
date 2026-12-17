// LaTeX to glyph paths for m.MathTex and m.Tex. MathJax lives in `tex-mathjax.ts`, and it loads
// only when a formula needs it: a video or a test with no math does not pay for it (#626).
// `MathTex` and `Tex` are sync, so the first formula cannot await a load. In Node, the entry
// gives `{ sync: requireTex }` (node.ts): the first formula loads MathJax with `require`. A browser
// has no sync load: there the entry gives `{ async: importTex }`, and the run awaits it when it
// opens, before the sync chapter code. `videoRun` keeps the client with `lazies.once`.
import type { Capability } from "@beff/diy";

import { fault } from "./errors.ts";
import type { Glyph } from "./generated/interfaces/aula-engine-engine.js";
import type { EngineClient } from "./load.ts";
import type { MathjaxClient } from "./tex-mathjax.ts";

/** Draws formulas with MathJax. Each client has its own MathJax document and caches. */
export interface TexClient {
  /** The glyphs of each part of a formula of `name`, at `fontSize`, centred later by the engine;
   * `separators[i]` goes after part `i`. Tex reads the parts as text-mode LaTeX, MathTex as math.
   * The engine of `client` shapes the text parts. A formula that does not parse throws a
   * AulaError that names the part. */
  texGlyphs(
    client: EngineClient,
    name: "MathTex" | "Tex",
    parts: readonly string[],
    separators: readonly string[],
    fontSize: number,
  ): Glyph[][];
}

/** The load of MathJax: a new client on each call. `sync`: the first formula of a run calls it,
 * so a run with no formula does not load MathJax. `async`: the run awaits it when it opens. */
export type TexSource = { readonly sync: () => TexClient } | { readonly async: () => Promise<TexClient> };

/** The MathJax client of a run (`TexSource`). */
export type TexCapability = Capability<"tex", TexSource>;

/** The client of `mathjax`: the engine of each call shapes the text parts, and its errors are
 * AulaErrors. */
export function texClientOf(mathjax: MathjaxClient): TexClient {
  return {
    texGlyphs: (client, name, parts, separators, fontSize) =>
      mathjax.texGlyphs(
        {
          fontsId: () => client.engine.fontsId(),
          shapeText: (text, face) => client.engine.shapeText(text, face),
          fault,
        },
        name,
        parts,
        separators,
        fontSize,
      ),
  };
}

/** Loads MathJax with a dynamic import, and makes a new client of it. */
export async function importTex(): Promise<TexClient> {
  return texClientOf((await import("./tex-mathjax.ts")).texClient());
}

// LaTeX to glyph paths for m.MathTex and m.Tex. MathJax lives in `tex-mathjax.ts`, and it loads
// only when a formula needs it: a video or a test with no math does not pay for it (#626).
// `MathTex` and `Tex` are sync, so the first formula cannot await a load. In Node, the entry
// gives `{ sync: lazies.sync(requireTex) }` (node.ts): the first formula loads MathJax with
// `require`. A browser has no sync load: there the entry gives `{ async: lazies.async(importTex) }`,
// and the run awaits it when it opens, before the sync chapter code.
import type { Capability } from "@beff/diy";

import { fault } from "./errors.ts";
import type { Glyph } from "./generated/interfaces/aula-engine-engine.js";
import type { EngineClient } from "./load.ts";
import type { TexClient } from "./tex-mathjax.ts";

/** The function that draws formulas: its name starts each error. */
export type Formula = "MathTex" | "Tex";

/** The MathJax client of a run. `sync`: the first formula calls it, so a run with no formula does
 * not load MathJax. `async`: the run awaits it when it opens. */
export type TexSource = { readonly sync: () => TexClient } | { readonly async: () => Promise<TexClient> };

/** The MathJax client of a run (`TexSource`). */
export type TexCapability = Capability<"tex", TexSource>;

/** Loads MathJax with a dynamic import, and makes a new client of it. */
export async function importTex(): Promise<TexClient> {
  return (await import("./tex-mathjax.ts")).texClient();
}

/** The glyphs of each part of a formula of `name`, at `fontSize`, centred later by the engine;
 * `separators[i]` goes after part `i`. Tex reads the parts as text-mode LaTeX, MathTex as math.
 * The engine of `client` shapes the text parts. A formula that does not parse throws a AulaError
 * that names the part. */
export function texGlyphs(
  client: EngineClient,
  tex: TexClient,
  name: Formula,
  parts: readonly string[],
  separators: readonly string[],
  fontSize: number,
): Glyph[][] {
  return tex.texGlyphs(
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

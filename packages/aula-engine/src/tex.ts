// LaTeX to glyph paths for m.MathTex and m.Tex. MathJax lives in `tex-mathjax.ts`, a chunk of its own.
// `MathTex` and `Tex` are sync, so a formula cannot await a load: the entry gives `importTex`, and
// `videoRun` awaits it when the run opens, before the sync chapter code, and keeps the client in
// `runStorage`.
import type { Capabilities, Capability } from "@beff/diy";

import { fault } from "./errors.ts";
import type { Glyph } from "./generated/interfaces/aula-engine-engine.js";
import { getEngine } from "./load.ts";
import type { RunStorageCapability } from "./run-storage.ts";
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

/** The load of MathJax for a run: a new client on each call. The run awaits it when it opens. */
export type TexCapability = Capability<"tex", (capabilities: Capabilities<RunStorageCapability>) => Promise<TexClient>>;

/** The client of `mathjax`: the engine of each call shapes the text parts, and its errors are
 * AulaErrors. */
function texClientOf(capabilities: Capabilities<RunStorageCapability>, mathjax: MathjaxClient): TexClient {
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

/** Loads MathJax with a dynamic import, and makes a new client of it. */
export async function importTex(capabilities: Capabilities<RunStorageCapability>): Promise<TexClient> {
  return texClientOf(capabilities, (await import("./tex-mathjax.ts")).texClient());
}

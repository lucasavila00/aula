import type { m } from "@beff/aula";

import { lexicon } from "./lexicon.ts";
import { BG, DIM, EQUITY, INK } from "./palette.ts";

/** The house style of the example kit: the chrome (title card, chapter card, docked heading) in
 * the colours of the palette, and the words of the lexicon. The `theme.ts` of a
 * repository lays it over the rules of the method: `m.mergeTheme(method, theme)`. */
export const theme: m.ThemePart = {
  picture: { background: BG, ink: INK, heading: INK, accent: EQUITY, docked: DIM },
  narration: { lexicon },
};

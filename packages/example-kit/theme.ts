import type { m } from "@beff/aula";
import { rules } from "@beff/aula-method";

import { lexicon } from "./lexicon.ts";
import { BG, DIM, EQUITY, INK } from "./palette.ts";

/** The house style of the example kit: the rules of the aula method for `aula check`, the chrome
 * (title card, chapter card, docked heading) in the colours of the palette, and the words of the
 * lexicon. A video or a series gives it as its
 * theme (`AulaVideo({ theme })`), or merges its own part over it (`m.mergeTheme(theme, part)`). */
export const theme: m.ThemePart = {
  ruleSet: rules,
  picture: { background: BG, heading: INK, accent: EQUITY, docked: DIM },
  narration: { lexicon },
};

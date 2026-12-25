import type { m } from "@beff/aula";

import { lexicon } from "./lexicon.ts";
import { BG, DIM, EQUITY, INK } from "./palette.ts";

/** The house style of the example kit: the chrome (title card, chapter card, docked heading) in
 * the colours of the palette, and the words of the lexicon. The rules of the method come from
 * the repository theme (`method` of `@beff/aula-method`, in the repository's `theme.ts`). A video or a
 * playlist gives it as its theme (`AulaVideo({ theme })`), or merges its own part over it
 * (`m.mergeTheme(theme, part)`). */
export const theme: m.ThemePart = {
  picture: { background: BG, ink: INK, heading: INK, accent: EQUITY, docked: DIM },
  narration: { lexicon },
};

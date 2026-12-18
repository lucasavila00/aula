import type { Lexicon } from "@beff/aula";

/** The names that the example projects and fixtures use, as a teacher says them, in words, with
 * phonemes for `aula` where misaki reads them badly. misaki reads `Mobject` as "mob-JECT" and
 * `addUpdater` as one word. A `say` is for every provider of voices. It is the lexicon of the
 * kit's `theme`; a project adds its own words in its part:
 * `theme: m.mergeTheme(theme, { narration: { lexicon: { aula: { say: "ow la" } } } })`. */
export const lexicon: Lexicon = {
  Mobject: { say: "M object" },
  Mobjects: { say: "M objects" },
  VMobject: { say: "V M object" },
  VMobjects: { say: "V M objects" },
  VGroup: { say: "V group" },
  MathTex: { say: "math tek" },
  addUpdater: { say: "add updater" },
  FINMA: { say: "fin-ma", phonemes: { aula: "fˈɪnmə" } },
  esbuild: { say: "E S build", phonemes: { aula: "ˌiːˌɛs bˈɪld" } },
};

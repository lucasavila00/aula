import type { Lexicon } from "@beff/aula";

/** The Manim names that the example projects use, as a teacher says them, in words. misaki
 * reads `Mobject` as "mob-JECT" and `addUpdater` as one word. A `say` is for every provider of
 * voices. A project spreads it into its own:
 * `AulaVideo({ lexicon: { ...lexicon, aula: { say: "ow la", phonemes: { aula: "ˈWlə" } } } })`. */
export const lexicon: Lexicon = {
  Mobject: { say: "M object" },
  Mobjects: { say: "M objects" },
  VMobject: { say: "V M object" },
  VMobjects: { say: "V M objects" },
  VGroup: { say: "V group" },
  MathTex: { say: "math tek" },
  addUpdater: { say: "add updater" },
};

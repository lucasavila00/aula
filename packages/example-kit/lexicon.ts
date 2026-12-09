import type { Lexicon } from "@beff/aula";

/** The Manim names that the example projects use, as a teacher says them, in words. misaki
 * reads `Mobject` as "mob-JECT" and `addUpdater` as one word, and a voice of Phonon reads the
 * text as written. */
const words = {
  Mobject: { say: "M object" },
  Mobjects: { say: "M objects" },
  VMobject: { say: "V M object" },
  VMobjects: { say: "V M objects" },
  VGroup: { say: "V group" },
  MathTex: { say: "math tek" },
  addUpdater: { say: "add updater" },
};

/** The readings of the Manim names for each provider of voices: the same words for `aula` and
 * for `phonon`. A project spreads each table into its own:
 * `defineProject({ lexicon: { aula: { ...lexicon.aula, aula: { phonemes: "ˈWlə" } }, phonon: { ...lexicon.phonon } } })`. */
export const lexicon: Lexicon = { aula: words, phonon: words };

import type { Lexicon } from "@beff/aula";

/** The Manim names that the example projects use, as a teacher says them. misaki reads
 * `Mobject` as "mob-JECT" and `addUpdater` as one word. A project spreads this object into
 * its own: `defineProject({ music: false, lexicon: { ...lexicon, aula: { phonemes: "ˈWlə" } } })`. */
export const lexicon: Lexicon = {
  Mobject: { say: "M object" },
  Mobjects: { say: "M objects" },
  VMobject: { say: "V M object" },
  VMobjects: { say: "V M objects" },
  VGroup: { say: "V group" },
  MathTex: { say: "math tek" },
  addUpdater: { say: "add updater" },
};

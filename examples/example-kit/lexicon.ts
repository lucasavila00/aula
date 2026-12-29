import type { Lexicon } from "@beff/aula";

/** The names that the example projects and fixtures use, as a teacher says them. It is the lexicon of the
 * kit's `theme`; a project adds its own words in its part:
 * `theme: { narration: { lexicon: { aula: { ipa: "ˈaʊlə" } } } }`. */
export const lexicon: Lexicon = {
  Mobject: { ipa: "ˈɛm ˈɒbdʒɛkt" },
  Mobjects: { ipa: "ˈɛm ˈɒbdʒɛkts" },
  VMobject: { ipa: "ˌviːˈɛm ˈɒbdʒɛkt" },
  VMobjects: { ipa: "ˌviːˈɛm ˈɒbdʒɛkts" },
  VGroup: { ipa: "ˈviː ˈɡɹuːp" },
  MathTex: { ipa: "ˈmæθ ˈtɛk" },
  addUpdater: { ipa: "ˈæd ʌpˈdeɪtə" },
  FINMA: { ipa: "ˈfɪnmə" },
  esbuild: { ipa: "ˌiːˈɛs ˈbɪld" },
};

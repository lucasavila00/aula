import { m } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";

// The language of aula.json gives the method's limits for Spanish.
// The word list of the kit is English: this project takes only its look.
export default m.mergeTheme(method, {
  picture: theme.picture,
  narration: {
    // Usual words that aula says right and is not sure of. Each one has one reading.
    lexicon: {
      de: { ipa: "de" },
      lo: { ipa: "lo" },
      más: { ipa: "ˈmas" },
      muestra: { ipa: "ˈmwestɾa" },
      nota: { ipa: "ˈnota" },
      programa: { ipa: "pɾoˈɡɾama" },
      sus: { ipa: "sus" },
    },
  },
});

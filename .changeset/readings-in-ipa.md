---
"@beff/aula": patch
"@beff/aula-method": patch
"@beff/aula-cli": patch
"@beff/aula-cloud": patch
---

A reading of a word is its exact sounds in the International Phonetic Alphabet (IPA), and each speech server gets them.

**Before:** you corrected how a voice says a word with another spelling: `pronounce("nginx", { say: "engine x" })`. Some sounds and stresses have no spelling. A speech server got only a text, with that spelling in it.

**Now:** you write the sounds: `pronounce("nginx", { ipa: "ˈɛndʒɪn ˈɛks" })`, and the same in `theme.narration.lexicon`. `{ say }` is an error. `aula check` gives an error for a sound that the language does not have. The page Narration of the method has the sounds of each language.

`POST /speech` has the new list `ipa`: the place of each word with exact sounds, and its sounds. The words come from the author and from the lexicon of aula. The text keeps the normal spelling. **A speech server must read `ipa`.** The name of a kept sentence includes `ipa`, so aula and aula-cloud make each sentence again one time, and a server that costs money takes the money again.

The `'s` directly after a word of `pronounce` is spoken too: before, the voice left it out.

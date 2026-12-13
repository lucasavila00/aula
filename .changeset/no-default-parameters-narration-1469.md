---
"@beff/aula-narration": minor
---

No default parameters outside the Manim CE API (#1469): the exported functions of this package that had a default now require that argument explicitly — `aulaVoiceUrl`'s `release`, `loadMusicBed`'s `mix`, the `lexicon` of `britishPhonemizer`/`portuguesePhonemizer`/`spanishPhonemizer`/`textTokens`, `inScriptOrder`'s `reading`, the `maxLength` of `splitPhonemes`/`batchesFromPhonemes`/`batchesOf`, and `narratorOf`'s phonemizer. Pass the former default explicitly.

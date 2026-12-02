---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The Kokoro narrator reads English as Kokoro's own pipeline does: misaki's British G2P (crates/aula-g2p), with eSpeak NG 1.52.0 for the words that misaki's dictionaries do not have. The engine has both, so the phonemes are the same in Node and in the browser. `phonemize` of `@beff/aula/text` gives them. The npm `phonemizer` package is no longer used. The engine now has eSpeak NG (GPL-3.0-or-later): see crates/aula-g2p/espeak/COPYING.

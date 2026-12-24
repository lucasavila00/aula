---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The files of the models that make the phonemes have int8 weights in place of fp16, for English, Portuguese and Spanish (aula-voice v0.0.5-aula-nn-g2p-en, v0.0.3-aula-nn-g2p-pt-br and v0.0.3-aula-nn-g2p-es-419). Each file is about 3 MB, not 6 MB. The training of the models is the same. The phonemes of a rare word can differ, and stored speech stays. The first run of each language downloads its new model file.

---
"@beff/aula": patch
---

Prebuild `spacy_en.json` into a zero-copy binary table (`spacy_en.bin`) so `Tokenizer::from_bin` skips runtime JSON parsing, `HashMap` construction, and rule pattern discovery.

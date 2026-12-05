---
"@beff/aula": minor
---

Move the G2P data (`gb_gold.bin`, `gb_silver.bin`, `spacy_en.bin`, `tagger.bin`, `symbols.txt`, ~10.5 MB) out of the compiled engine into plain files. `aula.core5.wasm` drops from 20.2 MB to 7.2 MB raw (10.3 MB to 2.9 MB gzipped). The engine's `loadG2pData` WIT function takes the five parts, and `initG2p()` (newly exported from `@beff/aula/run`) fetches them and hands them over; call sites that read words (narration, project loading, the build host) call it after `loadEngine()`. Byte-identical phonemization to the embedded build.

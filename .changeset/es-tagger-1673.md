---
"@beff/aula-cli": patch
"@beff/aula": patch
---

Spanish has a part-of-speech tagger: spaCy's `es_core_news_sm` 3.8.0 (GPL-3.0), in the Rust tagger of the engine, on the same path as the pt-BR tagger. The engine loads it when it first needs Spanish tags, in the CLI and in the browser workers, from the asset cache of each. The asset host serves its weights with their license files, and `aula site --copy-assets` copies them for an es video. No package has them. A failed download stops the work.

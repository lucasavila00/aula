---
"@beff/aula-cli": patch
"@beff/aula": patch
---

pt-BR has a part-of-speech tagger: spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0), in the Rust tagger of the engine. The engine loads it when it first needs pt-BR tags, in the CLI and in the browser workers, from the asset cache of each. The asset host serves its weights with their license files, and `aula site --copy-assets` copies them for a pt-BR video. No package has them. A failed download stops the work.

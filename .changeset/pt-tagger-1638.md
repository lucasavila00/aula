---
"@beff/aula-cli": patch
"@beff/aula": patch
---

A pt-BR root loads a part-of-speech tagger for Brazilian Portuguese: spaCy's `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0), in the Rust tagger of the engine. The asset host serves its weights with their license files, and the CLI keeps them in the asset cache. No package has them. A failed download stops the command.

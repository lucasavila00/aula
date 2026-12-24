---
"@beff/aula-cli": minor
---

English narration uses a new model for its phonemes (aula-voice v0.0.4-aula-nn-g2p-en). It reads technical language much better: names from code, file names, tools and abbreviations ("openai", "vite.config.ts", "the read function"). It also reads one letter or one word alone with a mark ("n!"). Some rare names are read worse ("Dijkstra"): give such a name its reading in the lexicon. The first run downloads the new model file (5.8 MB), and aula makes the stored speech of `aula/george` again.

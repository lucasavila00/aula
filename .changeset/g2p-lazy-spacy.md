---
"@beff/aula": patch
---

Compile the four spaCy tokenizer patterns lazily (`Tokenizer::from_bin` and `G2p::new()` no longer pay the ~12 ms fancy-regex compiles at construction) and build the Python `\S`/`\w` class tables once per process in `Tokenizer::from_json`, so repeated constructions are nearly free (#601). Also compile `en::G2p`'s two fixed patterns once per process instead of in every construction.

**Behavior note:** a malformed `spacy_en.bin` now panics on first tokenize instead of returning an error at construction; the bin is trusted build output.

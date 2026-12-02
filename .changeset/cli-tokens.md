---
"@beff/aula-cli": patch
---

New command `aula tokens`: it reads JSON lines of texts on stdin and writes Kokoro's token ids of each text, with the same text path as the narration (numbers, eSpeak NG phonemes, batches, token table). It runs no model. Training data that must match the narration uses it.

---
"@beff/aula": patch
---

Prebuild `symbols.txt` into a zero-copy UTF-8 sorted binary table (`symbols.bin`) so `Tagger` queries symbol IDs in place without allocating a `HashMap<String, u64>`.

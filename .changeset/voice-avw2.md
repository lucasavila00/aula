---
"aula-voice": patch
"aula-engine": patch
---

The aula-voice weight file of each language is now 17.2 MB (34.1 MB before): int8 for the acoustic stack and the head blocks, f16 for three head tensors, float32 for the rest (format `AVW2`). The engine decodes it to float32 at load. The durations and the word times do not change. The first cue waits for half the download.

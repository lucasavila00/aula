---
"@beff/aula-cli": patch
---

The `aula` program for Linux uses the memory allocator `mimalloc`, and not the one of musl. Each command uses less processor time: `aula check` of a video about 17% less. Its peak memory is 16 to 23% higher.

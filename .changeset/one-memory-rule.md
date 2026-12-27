---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula starts each piece of its work when an estimate of its memory fits in the free memory.

**Before:** each piece of work counted as 256 MB, and a command looked at the free memory one time. A 4K export takes about 700 MB for each chapter, so it could fill the memory of a small computer. During an export, `aula check` waited until a chapter of the export was ready.

**Now:** each kind of work has its own estimate, for example 270 MB for a chapter at 1080p and 890 MB at 4K. aula looks at the memory before each piece starts, and keeps 1 GB free. With little memory, an export makes fewer chapters at the same time. `aula check` does not wait for an export.

A chapter that never fits is an error before the export starts. When the system stops `ffmpeg`, the error says that the memory was full and what to do.

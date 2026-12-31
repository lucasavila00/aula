---
"@beff/aula-cli": patch
---

Two `aula` programs download a voice or music file one time.

**Before:** two `aula` programs that started with an empty asset cache both downloaded the same file, for example the 30 MB of a voice.

**Now:** one of them downloads the file, and the other one waits for it. When the first one stops, the other one downloads the file.

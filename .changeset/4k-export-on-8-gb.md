---
"@beff/aula-cli": patch
---

A computer that is sold with 8 GB of memory can export in 4K.

**Before:** `aula export --resolution 2160` needed exactly 8 GB. Such a computer has a little less for programs, for example 7.7 GB, so the export was an error, also with `limits.maxMemoryGigabytes` at 8.

**Now:** the export starts when aula can use 7 GB or more.

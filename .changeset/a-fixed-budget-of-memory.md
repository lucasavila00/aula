---
"@beff/aula-cli": patch
---

Commands no longer wait with no end for memory. aula shares `limits.maxMemoryGigabytes` between its work with fixed sizes, and no longer looks at the memory that is in use. **Before:** one command that did not end could stop the commands of all projects. **Now:** the other commands go on. Work that is larger than the limit is an error at once.

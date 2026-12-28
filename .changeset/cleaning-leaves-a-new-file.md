---
"@beff/aula-cli": patch
---

The cleaning of the cache checks that it has the lock of the same file that it removes.

**Before:** in rare cases, the cleaning removed a file that another command had just started to write, and that command failed with `cannot write …: No such file or directory`.

**Now:** the cleaning leaves that file.

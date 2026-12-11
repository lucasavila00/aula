---
"@beff/aula": patch
"@beff/aula-cli": patch
---

A weight-file header whose JSON string has a lone `\u` surrogate escape now fails with "bad \u escape" instead of silently reading a replacement character (#1331). A valid surrogate pair reads as its character.

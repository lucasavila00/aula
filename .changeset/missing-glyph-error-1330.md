---
"@beff/aula": patch
"@beff/aula-cli": patch
---

A character that no font of a text has a glyph for is now an error (`layout-glyph`), not a warning (#1330): `aula check` reports it and exits non-zero, and `aula export` stops at the check instead of shipping a box. The other layout findings (tiny text, overlap, safe area) stay warnings.

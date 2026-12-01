---
"@beff/aula-method": patch
---

The `paragraph` check of `@beff/aula-method` no longer warns about slide words in a note, such as "pill" or "caption". The check read only the note, which the viewer does not see, and it found words inside longer words ("spilled" gave "pill"). Rule 3 of the pictures ("A note is a picture, not a slide") stays as a rule for the picture reviewer.

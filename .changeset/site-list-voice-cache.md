---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula build` writes the cache number of each voice in the site list. Without it, each page of the player stopped with "the site list does not match this page". The site list now gets each field of a voice from the one definition of a voice, so it cannot miss a new field.

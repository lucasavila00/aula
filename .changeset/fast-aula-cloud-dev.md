---
"@beff/aula-cloud": patch
---

`aula-cloud dev` starts faster: it reads the keys of the local R2 in one pass, not with one Wrangler process for each hosted file (`77` for English).

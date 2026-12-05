---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` warns when text overlaps a painted shape (a closed or filled region, or an image) unless the text lies fully inside that shape. A caption that sits on a box border is a warning; a label drawn inside its chip is not (#618).

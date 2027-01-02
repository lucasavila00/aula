---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A number with a point and two digits asks when more than one of its readings is correct: each digit, the two digits as a number, a time. This is now the same in English, Portuguese and Spanish.

**Before:** for `3.14`, the Portuguese voice said "três ponto catorze", and the Spanish error did not have "tres punto uno cuatro". The Spanish voice said "tres punto setenta y cinco" for `3.75`.

**Now:** the author picks "três ponto um quatro", "três ponto catorze" or "três e catorze" for `3.14`, and "tres punto siete cinco" or "tres punto setenta y cinco" for `3.75`. `3.5` and `3,14` do not change.

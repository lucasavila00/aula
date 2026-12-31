---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

aula reads a number or a sign aloud only when its form has one meaning. Another form is an error of `aula check`.

**Before:** aula took one meaning of `10-20`, `5m`, `12x`, `50000`, `$ 20` in Spanish, or `200` with no noun in Portuguese and Spanish, and gave no message or only a note. The narration could say a wrong word.

**Now:** each of these is the error `say-unread`, which says why the form is not clear and what to write: `10–20`, `5 m`, `12×`, `50,000`, `US$ 20`, "duzentas". More forms with one meaning are read, for example `9.81 m/s²`, `2020-05-02`, `H₂O` and `século XIX`. A number in Portuguese and Spanish takes the gender of its noun, also when an adjective is between them. The note `ambiguous` of `aula check` is gone.

[Pronunciation](https://github.com/lucasavila00/aula/blob/main/packages/aula-method/reference/narration.md#pronunciation) has the two tables.

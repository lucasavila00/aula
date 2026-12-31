---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

aula reads a number or a sign aloud only when its form has one meaning. Another form is an error of `aula check`.

**Before:** aula took one meaning of `5m` ("five m"), `12x`, `50000`, `$ 20` in Spanish ("veinte pesos"), or `200` with no noun in Portuguese and Spanish ("duzentos"), with no message or only a note. Some common forms had wrong words: `9.81 m/s²` was "nine point eight one m s squared".

**Now:** a form with more than one meaning is the error `say-unread`, which says why the form is not clear and what to write: `5 m`, `12×`, `50,000`, `US$ 20`, "duzentas". More forms with one meaning are read, for example `9.81 m/s²`, `pp. 5–7`, `sin(30°)` and `World War II`. The note `ambiguous` of `aula check` is gone.

[Pronunciation](https://github.com/lucasavila00/aula/blob/main/packages/aula-method/reference/narration.md#pronunciation) has the two tables.

---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula check` asks the author when the words beside a number leave more than one reading.

**Before:** the rule of each form looked at the words beside it and picked. `This 16 GB stick is full.` was "gigabytes", `The limit is 2048 percent.` was "twenty forty eight", `404` was "four hundred and four", and `2 pacientes` was "dois".

**Now:** the words beside a form only remove a reading that the grammar makes impossible. What is left with two readings is the error `say-unclear`, with a line to copy for each one:

- An English unit or currency before a word that can be a noun: `this 16 GB stick`, `the $5 bill`. `a 16 GB stick` and `it has 16 GB.` are clear.
- A unit with no number: `the kg`.
- An English number from `1000` to `2099`, when no word such as "in" or "since" shows a year: `the 1945 elections`.
- A number such as `404` that counts nothing.
- In Portuguese and Spanish, a number before one noun for men and women: `200 atletas`. `os 200 atletas` is clear.

`às 2:30` and `a las 8:30` are times, and are not errors any more.

---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

aula reads a number, a unit or a currency from its own characters only, and with two readings `aula check` asks the author.

**Before:** the rule of each form looked at the words beside it and picked. `This 16 GB stick is full.` was "gigabytes", `In 1945` was a year, and `200 casas` was "duzentas".

**Now:** each of these forms is the error `say-unclear`, with a line to copy for each reading:

- An English unit or currency: `16 GB`, `$5`. Write `16 gigabytes` or `5 dollars`.
- A unit with no number: `the kg`.
- An English number of three or four digits with no comma: `1945`, `404`, `110`. `1,945`, `200` and `May 1968` are clear.
- An English range (`10–20`), an English decimal with two digits (`3.14`), `007`, and `5 m`.
- An English day with no year or ending: `May 2`. `May 2, 2020` and `May 2nd` are clear.
- A Portuguese or Spanish number with a gender: `200`, `21`, `1938`, `½`. Write the words.
- A round number of millions in Portuguese and Spanish: `4.000.000`. Write `4 milhões de livros`.
- The Spanish `1.º` and `3.º`.

These forms have no line to copy, and the error says what to write: `2 May 2020`, `World War I`, `1914-1918`, and in Portuguese and Spanish `2½` and `I`.

An English date is said with the month first: `2020-05-02` is "May the second, twenty twenty".

`Press Z!` is not an error any more. `5!` and `n!` stay errors.

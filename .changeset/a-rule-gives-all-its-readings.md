---
"@beff/aula-cli": minor
---

A rule of the text step gives all its readings, and one function decides.

**Before:** the rules for numbers, dates and signs had an order, and the first one that read a text won. `v2` was "v two", with no word about "version two". `1024-byte` was an error with no line to copy.

**Now:** no rule comes before another one. When the rules that match a text have one reading, aula says it. When they have more, `aula check` stops with `say-unclear` and a line to copy for each one:

- `v2` is "v two" or "version two".
- `1024-byte` and `1024–2048 bytes` have the words of the year and those of the quantity.
- `km` before a dash with no spaces (`5 km—and`) is an error. It was said as the word "km".
- `2/13/2020` is said in English, because only one of the two dates exists.

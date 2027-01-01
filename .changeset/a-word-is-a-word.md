---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

**Before:** aula read some formulas aloud, and a word beside one letter could become mathematics: "No es tan a menudo" was spoken "No es tangente a menudo".

**Now:** a word is always itself, and aula does not read mathematics or chemistry. A formula in a `say` is the error `say-unclear`: `y = 3x + 2`, `x²`, `f(x)`, `H₂O`, `10²³`. Write the words ("x squared"), or keep one written word in the captions with `pronounce`. Numbers are read as before, with a sign (`~40`, `12×`), a fraction (`½`) or a unit (`9.81 m/s²`), and so is a Greek letter alone (`π`).

- A text with a sign as in a formula is an error too: for `Ctrl+C`, write "Control C".
- A hyphen or an en dash between spaces is an error too. Write `—` for a pause, and `10–20` for a range.

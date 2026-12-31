---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

aula gives an error for a text or an option that it cannot use as you wrote it.

**Before:** aula dropped or changed some of them with no message. `<span color=#FF0000>` had no colour, `slant: "italics"` was upright, a wrong name in `edgeConfig` had no effect, and `3:16` was always read as a time.

**Now:** each one is an error that shows what you wrote and what to write.

| You write | What to do |
| --- | --- |
| An attribute of `MarkupText` with no quotes, with a wrong name, or two times | Write `<span foreground="#FF0000">` |
| A wrong word for an option with a fixed list of words, such as `slant: "italics"` | Write one of the words that the error lists |
| A name in the options of a `Graph` that is not one of its vertices or edges | Correct the name. `"b,a"` is the edge `"a,b"` of a `Graph`, and not of a `DiGraph` |
| A `layout` with no position for a vertex | Give the position |
| A number of a `NumberLine` with more decimal places than its label | Set `decimalNumberConfig.numDecimalPlaces` |
| `9:30` or `3:16` in a `say` | `9:30 am` (`9h30` in Portuguese and Spanish), or the words |
| `V = abc` or `mc²` in a `say` | `V = a b c`, `m c²`, or the full name |
| `sentencePauseSeconds` or `paragraphPauseSeconds` below 0.35 | 0.35 or more |
| `aula preview 0:14` | `aula preview 0`: the title card has no lines |

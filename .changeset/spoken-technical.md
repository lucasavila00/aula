---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula check` gives the new note `unread` for a word with a digit or a sign that no rule of aula reads (`Ca2+`, `24/7`, `555-1234`). The note has what the voice says now and the line that fixes it: write the words, or `pronounce("Ca2+", { say: "…" })`.

The step that writes numbers and signs as words has more rules, in English, Portuguese and Spanish. A rule reads a form only when the form has one reading:

| Written | Said |
| --- | --- |
| `12x`, `~5ms`, `30+` | "twelve times", "about five milliseconds", "thirty plus" |
| `10-20%`, `1939-45` | "ten to twenty percent", "nineteen thirty nine to forty five" |
| `$5M`, `$20/month` | "five million dollars", "twenty dollars per month" |
| `3.6 m/s`, `60 fps` | "three point six metres per second", "sixty frames per second" |
| `1h30m`, `9am` | "one hour and thirty minutes", "nine AM" |
| `v1.4.2`, `3.10` | "v one point four point two", "three point one zero" |
| `index.d.ts`, `https://example.com` | "index dot D dot T S", "example dot com" |
| `C++`, `--watch`, `TCP/IP` | "C plus plus", "dash dash watch", "TCP IP" |
| `e.g.`, `Dr. Lee`, `No. 5`, `Part II` | "for example", "Doctor Lee", "number five", "Part two" |

`n!` and fractions other than halves, thirds and quarters have no rule now: `aula check` gives the note `unread` for them.

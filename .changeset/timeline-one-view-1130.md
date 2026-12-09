---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula timeline` is the one text view of a video (#1130). It prints each finding of `aula check` under its row, the notes, the pace and the count line of `check`, and it exits with code 1 on an error. With an error, the rows have `-` in place of a second. `aula timeline <video> <chapter>:<line>` prints only the paragraph of that line. `aula timeline --json` prints the whole model of the video: the keys of before stay, with the counts of `check --json`, the findings and the notes, and each row with its line, second, text, findings and the name of its still.

Breaking changes:

- `aula script` is removed. The agent reads `aula timeline`; the person reads and hears the video in `aula web`.
- `aula preview` writes only pictures: no `moves.md` (#1124). It prints no warnings: the errors that stop it, the paths of the contact sheets, and the count line.
- `aula check` prints its findings in the order of `aula timeline`.

The skill says "run `aula timeline`" in place of "read `moves.md`", and the `[preview]` tag of RULES.md is now `[core]`.

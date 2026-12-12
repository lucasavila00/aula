---
"@beff/aula": minor
"@beff/aula-cli": minor
---

`AulaVideo` and `AulaSeries` take `warningsAreErrors` (#1409): when the resolved value is `true` (the video's own, else the nearest series above it), `aula check` reports each warning of the video as an error — a finding of a rule of the theme or of a kit (`s.warn`) prints as `error[<code>]`, counts as an error in the count line (`--json` gives `severity: "error"`) and makes the exit code 1. A note is not a warning and does not change, a rule that is off gives no finding, and `timeline`, `preview` and `export` keep the warnings as warnings. The default is false.

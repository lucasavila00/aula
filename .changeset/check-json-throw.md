---
"@beff/aula-cli": patch
---

`aula check --json` and `aula timeline --json` print one JSON object for every outcome. An error that stops the command, such as a video module that throws while it runs, is a finding of that object, with the same code, message and place as the text output. In a series, a video whose check fails and the findings of the series are JSON objects too.

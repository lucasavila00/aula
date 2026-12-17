---
"@beff/aula-cli": patch
---

With `--json`, `aula check` and `aula timeline` print one JSON object for every outcome. An error that stops the command, such as a video module that throws, is a finding of that object, with the same code, message and place as the text output. In a series, a video whose check fails and the findings of the series are JSON objects too.

---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`aula timeline` prints a pace report for each chapter and for the video (#811): the words a minute over the full length, the longest paragraph (spoken words, seconds and its line), the share of silence, the longest silence, the longest still picture, the mean time between two moves, and the narration waits. The engine computes these numbers on the narrator's clock, from the same spoken words and word times as the density warnings of `aula check`. `aula timeline --json` prints the same numbers as one JSON object. `aula check` does not print the report.

---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`aula check`, `aula timeline` and `aula preview` send the cues to the narrator while the order pass runs its checks, not after it: the order pass lets the worker pool run between chapters, so the pool starts its workers and gives them the cues during it. The narrator reads and hashes aula-voice's weight file once for each command, in one read. An error of the order pass is the result, with the same output as before; the cue work in progress then ends with the command.

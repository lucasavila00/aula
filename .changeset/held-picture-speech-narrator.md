---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`aula check`: the `held-picture-speech` warning now uses the narrator's word times. Before, it counted the written words at 2.5 words a second. Now it comes with the timing warnings (narration waits, slow moves, long paragraphs, fast chapters), and an estimate of the narration gives no warning.

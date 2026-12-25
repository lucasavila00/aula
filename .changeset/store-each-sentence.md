---
"@beff/aula-cli": patch
---

`aula narrate` writes the speech of each sentence under a temporary name and then moves it to its name, the hash. So a file with the name of a hash is complete, and aula-cloud stores the speech of each sentence about a second after it is made. When a build fails or stops in its narration, the next build makes only the sentences that are missing.

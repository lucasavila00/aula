---
"@beff/aula-cli": patch
---

`aula mix` does not check the types of the videos: `aula build` checked the same files before it. `aula build` opens the repository one time after its check, and makes the narration script of each video one time for all the files of the site.

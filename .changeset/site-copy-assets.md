---
"@beff/aula-cli": minor
---

`aula site --copy-assets` puts the voice files and the music stems that the projects use into the site, in `aula-assets/` (#958). The page loads them from the site, so the site works with no network to aula's hosts. The page still checks the SHA-256 of each file. With no `--copy-assets`, the page loads them from aula's hosts, as before.

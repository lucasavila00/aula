---
"@beff/aula-cli": patch
---

The player keeps aula-voice's weight file and the stems of the music in the browser's Cache Storage, by their URL, after it checks their SHA-256. A new load, or a load after a deploy of the site, does not download them again (#961).

---
"@beff/aula-cli": patch
---

`aula web` now serves a video page at its path without a trailing slash (`/<video>` and `/<video>/article`), as a static host does, instead of answering 404. A path that is not a file of the site is still 404.

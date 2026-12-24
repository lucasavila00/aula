---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The pages of `aula build` load the voices, the text models and the music from aula's CDN, also when `aula.json` sets `cloud`. Before, they loaded them from that aula-cloud install, so a site on another host lost its voice and its music when the install stopped or changed its address.

- `cloud` is now only the place that the `aula` command downloads these files from. The copies of `aula build --copy-cdn` still come from it.
- In aula-cloud, the player loads the weight file of the default voice from the `cdn` of the host data, as each other file.

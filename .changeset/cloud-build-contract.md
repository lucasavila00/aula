---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
"@beff/aula-method": minor
"@beff/aula-player": minor
---

`aula cloud-build` writes the whole cloud build of a root in one process: the check, the narration of `cloud/voice`, the site and the diff from the base. It writes the site with the cloud voice files and `result.json`, the contract 1 of aula-cloud with its narration requests and its Beff types. `aula cloud-build --contracts` prints `1`. A failed check writes its errors in `result.json` and exits with 0. `aula-cloud-voice.json` now also lists the cue hashes of the site, and the player reads that list with the same parser.

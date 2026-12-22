---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
---

aula-cloud gets the player of a video from npm, one time for each version of aula. The player files are at `/aula-npm/<aula version>/`. A build with an aula that aula-cloud already has does no work for the player, and a repository cannot change its player. The package `@beff/aula-cli` lists the files of its player in the field `aulaPlayer` of its `package.json`, and `aula build --json-metadata` does not write `npm`.

Reset the install of aula-cloud and build the videos again with this version of aula.

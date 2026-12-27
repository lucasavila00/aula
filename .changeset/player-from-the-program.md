---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

New command `aula player <folder>`: it writes the web player of this version of aula into a new or an empty folder, with no project. aula-cloud gets the player of each version with it. The player leaves the npm package `@beff/aula-cli`, with the field `aulaPlayer` of its `package.json`: the program has it. A site of `aula build --for-server` has no player.

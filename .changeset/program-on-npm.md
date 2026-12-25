---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

npm installs the `aula` program with `@beff/aula-cli`, in one optional package for each system: `@beff/aula-cli-linux-x64`, `@beff/aula-cli-linux-arm64` and `@beff/aula-cli-darwin-arm64`. No person downloads it, checks it or puts it on `PATH`. The `aula` command works with Node 22.15, or 24 or later. The GitHub release has only the notes.

aula-cloud gets the program and the player of a version from npm, and checks the integrity of each one. It needs no access to github.com. The setting `sources.releases` goes away.

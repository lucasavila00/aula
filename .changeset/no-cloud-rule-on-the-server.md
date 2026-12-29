---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

**aula-cloud builds a project whose `aula.json` has no `cloud`.**

**Before:** the server refused such a project before the build. The author added `cloud`, pushed again, and only then got the errors of the videos with no `linkId`.

**Now:** a build of aula-cloud has its own address, so it does not need the field. A video with no `linkId` is the error `link-id-missing`, with the line to write. `aula check --cloud <origin>` also gives this error.

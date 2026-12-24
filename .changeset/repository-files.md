---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

An import with a path that goes out of the folder of `aula.json` is an error, `import-outside`, in each command. An absolute path is the same error. The error is at the line of the import. No setting turns it off. `entry` and `theme` of `aula.json` must also be in the folder (`bad-entry`).

Before, `aula build` made a site with no chapters for a video from a folder above, and showed no error.

To use code from another folder, move it into the folder of `aula.json`, or import it from a package: `import { kit } from "my-kit"`. A package can also give a video.

`videos` of `RepositoryFacts` has no video of a package, so `repository-layout` gives no warning for it.

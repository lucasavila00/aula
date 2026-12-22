---
"@beff/aula-cloud": minor
---

aula-cloud builds repositories whose aula is a native program. For each build, the Worker downloads the program of the version that the repository pins from its GitHub release, checks its SHA-256 and gives it to the build. A file that is not there or that has another SHA-256 fails the build, with the reason. A repository with an older version of aula builds as before.

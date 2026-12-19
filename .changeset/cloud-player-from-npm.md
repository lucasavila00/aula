---
"@beff/aula-cloud": minor
---

aula-cloud gets the player of each aula version from npm the first time a site needs it, stores it in R2 and serves it from there. A release no longer adds the player to the dependencies of `@beff/aula-cloud`, and a deploy copies no player into the Worker's static assets, so the package, the install and each deploy stay the same size with each release.

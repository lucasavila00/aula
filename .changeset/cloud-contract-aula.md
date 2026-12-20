---
"@beff/aula-cloud": patch
"@beff/aula-method": patch
---

aula-cloud refuses an aula that is older than the first release that writes contract 1 (0.43.0), and the one-line refusal names that release: `aula <version> has no aula build: use aula 0.43.0 or later`. CI builds a video with the first and the last release of each contract from npm.
